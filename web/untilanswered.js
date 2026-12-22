export async function untilAnswered(request, wait = (ms) => new Promise((done) => setTimeout(done, ms))) {
  for (let delayMs = 500; ; delayMs = Math.min(delayMs * 2, 5000)) {
    try {
      return await request();
    } catch {
      await wait(delayMs);
    }
  }
}
