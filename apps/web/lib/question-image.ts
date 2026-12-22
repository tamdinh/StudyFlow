export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Where a picture in a question is. The address checks who is asking. */
export const questionImagePath = (assetId: string) => `/api/v1/question-assets/${assetId}`;
