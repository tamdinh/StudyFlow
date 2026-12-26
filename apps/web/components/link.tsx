"use client";

import NextLink, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { PageLoading } from "@/components/page-loading";

function WhilePending() {
  return useLinkStatus().pending ? <PageLoading /> : null;
}

/**
 * The link to use for pages of the application. Most of them are rendered on the server, which can
 * take seconds, and this one says so from the moment it is pressed.
 */
export default function Link({ children, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink {...props}>
      {children}
      <WhilePending />
    </NextLink>
  );
}
