"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  answerSaveSchema,
  saveResponseSchema,
  submitResponseSchema,
  type AnswerSave,
} from "@/lib/exam-schemas";
import type { AnswerState } from "./exam-view";

const PAUSE_MS = 800;
const RETRY_MS = 3000;
const LONGEST_RETRY_MS = 30_000;

export type SavedQuestion = AnswerState & { id: string; sequence: number };
export type SaveStatus = "saved" | "saving" | "offline" | "conflict";

const backupKey = (attemptId: string) => `studyflow-attempt-${attemptId}`;

/** What this browser could not send before the page was closed. Older than the server's is useless. */
function readBackup(attemptId: string, questions: SavedQuestion[]): AnswerSave[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(backupKey(attemptId)) ?? "[]");
    const saves = z.array(answerSaveSchema).safeParse(stored);
    if (!saves.success) return [];
    return saves.data.filter((save) =>
      questions.some(({ id, sequence }) => id === save.questionId && sequence < save.sequence),
    );
  } catch {
    return [];
  }
}

function writeBackup(attemptId: string, saves: AnswerSave[]) {
  try {
    if (saves.length === 0) localStorage.removeItem(backupKey(attemptId));
    else localStorage.setItem(backupKey(attemptId), JSON.stringify(saves));
  } catch {
    // Storage can be full or switched off. Saving to the server does not depend on it.
  }
}

/**
 * Keeps an attempt's answers and saves them: after a pause in typing, one request at a time, again
 * and again while there is no connection. What is not saved yet is also kept in this browser. Runs
 * in the browser only.
 */
export function useAutosave({
  attemptId,
  questions,
  onClosed,
  onServerTime,
}: {
  attemptId: string;
  questions: SavedQuestion[];
  /** The attempt was handed in, here or elsewhere. */
  onClosed: () => void;
  /** Its difference from this device's clock, in milliseconds. */
  onServerTime: (offset: number) => void;
}) {
  const [recovered] = useState(() => readBackup(attemptId, questions));
  const [answers, setAnswers] = useState<Record<string, AnswerState>>(() =>
    Object.fromEntries(
      questions.map(({ id, answer, markedForReview }) => [
        id,
        recovered.find(({ questionId }) => questionId === id) ?? { answer, markedForReview },
      ]),
    ),
  );
  const [status, setStatus] = useState<SaveStatus>(recovered.length > 0 ? "saving" : "saved");
  const unsaved = useRef(new Map(recovered.map((save) => [save.questionId, save])));
  const sequences = useRef(
    new Map(
      questions.map(({ id, sequence }) => [
        id,
        recovered.find(({ questionId }) => questionId === id)?.sequence ?? sequence,
      ]),
    ),
  );
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const isSending = useRef(false);
  const failures = useRef(0);
  /** After a conflict, or once it is handed in. */
  const hasStopped = useRef(false);
  const callbacks = useRef({ onClosed, onServerTime });
  useEffect(() => {
    callbacks.current = { onClosed, onServerTime };
  });

  const post = useCallback(
    (path: "answers" | "submit", saves: AnswerSave[], keepalive = false) =>
      fetch(`/api/v1/exam-attempts/${attemptId}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answers: saves }),
        keepalive,
      }),
    [attemptId],
  );

  /** With nothing unsaved it still asks the server for the time, and whether the attempt is open. */
  const send = useCallback(
    async function send(): Promise<void> {
      if (isSending.current || hasStopped.current) return;
      isSending.current = true;
      clearTimeout(timer.current);
      const batch = [...unsaved.current.values()];
      if (batch.length > 0) setStatus("saving");
      let wait: number | undefined;
      try {
        const sentAt = Date.now();
        const response = await post("answers", batch);
        if (!response.ok) throw new Error(`Saving answered ${response.status}`);
        const { status: result, now } = saveResponseSchema.parse(await response.json());
        callbacks.current.onServerTime(now - (sentAt + Date.now()) / 2);
        failures.current = 0;
        if (hasStopped.current) return;
        if (result === "closed") {
          hasStopped.current = true;
          writeBackup(attemptId, []);
          callbacks.current.onClosed();
          return;
        }
        if (result === "conflict") {
          hasStopped.current = true;
          setStatus("conflict");
          return;
        }
        for (const { questionId, sequence } of batch) {
          if (unsaved.current.get(questionId)?.sequence === sequence) {
            unsaved.current.delete(questionId);
          }
        }
        writeBackup(attemptId, [...unsaved.current.values()]);
        if (unsaved.current.size === 0) setStatus("saved");
        else wait = PAUSE_MS;
      } catch {
        failures.current += 1;
        setStatus("offline");
        wait = Math.min(RETRY_MS * 2 ** (failures.current - 1), LONGEST_RETRY_MS);
      } finally {
        isSending.current = false;
      }
      if (wait !== undefined) timer.current = setTimeout(() => void send(), wait);
    },
    [attemptId, post],
  );

  useEffect(() => {
    // Also after a moment, so that two quick changes of the page do not each send one.
    timer.current = setTimeout(() => void send(), 0);
    const sendNow = () => void send();
    /** The page may be gone in a moment. This request outlives it. */
    const sendLast = () => {
      if (document.visibilityState !== "hidden" || hasStopped.current) return;
      const saves = [...unsaved.current.values()];
      // Its answer is not awaited, so the same answers go again if the page stays open.
      if (saves.length > 0) post("answers", saves, true).catch(() => {});
    };
    window.addEventListener("online", sendNow);
    document.addEventListener("visibilitychange", sendLast);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("online", sendNow);
      document.removeEventListener("visibilitychange", sendLast);
    };
  }, [post, send]);

  const change = (questionId: string, next: AnswerState) => {
    if (hasStopped.current) return;
    setAnswers((current) => ({ ...current, [questionId]: next }));
    const sequence = (sequences.current.get(questionId) ?? 0) + 1;
    sequences.current.set(questionId, sequence);
    unsaved.current.set(questionId, { questionId, sequence, ...next });
    writeBackup(attemptId, [...unsaved.current.values()]);
    setStatus((current) => (current === "offline" ? current : "saving"));
    // While there is no connection, the next try is already planned.
    if (isSending.current || failures.current > 0) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void send(), PAUSE_MS);
  };

  /** False when the server could not be reached: nothing is lost, and it can be tried again. */
  const submit = async (): Promise<boolean> => {
    if (status === "conflict") return false;
    try {
      const response = await post("submit", [...unsaved.current.values()]);
      if (!response.ok) return false;
      const { status: result } = submitResponseSchema.parse(await response.json());
      hasStopped.current = true;
      clearTimeout(timer.current);
      if (result === "conflict") {
        setStatus("conflict");
        return false;
      }
      writeBackup(attemptId, []);
      return true;
    } catch {
      return false;
    }
  };

  /** Drops what is only here, before loading the newer answers from the server. */
  const reload = () => {
    writeBackup(attemptId, []);
    window.location.reload();
  };

  return { answers, status, change, submit, reload };
}
