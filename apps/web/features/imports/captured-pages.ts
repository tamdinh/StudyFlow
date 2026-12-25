/**
 * Photos on their way from the camera of the bar at the bottom to the upload form. Files cannot be
 * carried in an address, so they wait here for the form to open.
 */
type Receiver = (pages: File[]) => void;

let receiver: Receiver | undefined;
let waiting: File[] = [];
let held = 0;

export function deliverPages(pages: File[]) {
  if (receiver) receiver(pages);
  else waiting = pages;
}

export function receivePages(receive: Receiver) {
  receiver = receive;
  if (waiting.length) receive(waiting);
  waiting = [];
  return () => {
    receiver = undefined;
  };
}

/** How many photos the form already has, so that the numbers of the next ones go on. */
export const holdPages = (count: number) => {
  held = count;
};

export const heldPages = () => held;
