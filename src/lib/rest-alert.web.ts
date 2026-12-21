/** The web app has no phone notifications; same API as rest-alert.ts. */
export async function cancelRestAlert(): Promise<void> {}
export async function scheduleRestAlert(_seconds: number, _next: string | null): Promise<void> {}
