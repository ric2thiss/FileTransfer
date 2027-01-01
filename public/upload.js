const RELAY_ORIGIN = window.RELAY_API_ORIGIN || "";
// Keep acknowledged parts only for the current, unchanged selection in this tab.
const pendingTransfers = new WeakMap();

async function uploadFiles(files, progress) {
  const controller = new AbortController();
  const { signal } = controller;

  async function post(path, body, token = "start") {
    // Starting twice reserves storage twice. Only parts and completion are idempotent.
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      try {
        const response = await fetch(RELAY_ORIGIN + "/api/uploads" + path, {
          method: "POST",
          headers: { "X-Relay": token },
          body,
          signal: AbortSignal.any([signal, AbortSignal.timeout(300000)]),
        });
        const result = await response.json();
        if (response.ok && !result.error) return result;
        const error = new Error(result.error || "Upload failed.");
        error.status = response.status;
        throw error;
      } catch (error) {
        if (
          signal.aborted ||
          !path ||
          attempt >= 2 ||
          (error.status < 500 && ![408, 429].includes(error.status))
        )
          throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, 800 * (attempt + 1)),
        );
      }
    }
  }

  let state = pendingTransfers.get(files);
  if (
    state &&
    (Date.now() >= state.expires ||
      files.length !== state.selection.length ||
      files.some((f, i) => f !== state.selection[i]))
  ) {
    pendingTransfers.delete(files);
    state = null;
  }
  if (!state) {
    const start = await post(
      "",
      JSON.stringify(files.map(({ name, size }) => ({ name, size }))),
    );
    state = { ...start, selection: [...files], parts: [], sent: 0 };
    pendingTransfers.set(files, state);
  }

  const { code, token, partSize, parts } = state;
  const data = new Blob(files);
  let next = 0;
  function update() {
    progress(data.size ? Math.floor((state.sent / data.size) * 99) : 99);
  }
  async function sendNext() {
    while (!signal.aborted && next < data.size) {
      const start = next;
      next += partSize;
      const index = start / partSize;
      if (parts[index]) continue;
      const part = data.slice(start, next);
      const receipt = await post("/" + code + "/" + (index + 1), part, token);
      signal.throwIfAborted();
      parts[index] = receipt;
      state.sent += part.size;
      update();
    }
  }
  try {
    update();
    await Promise.all([sendNext(), sendNext(), sendNext()]);
    const result = await post(
      "/" + code + "/complete",
      JSON.stringify(parts),
      token,
    );
    pendingTransfers.delete(files);
    return result;
  } catch (error) {
    controller.abort();
    if ([400, 403, 404, 410].includes(error.status)) {
      pendingTransfers.delete(files);
      throw error;
    }
    throw Error(
      "Upload interrupted. Keep this tab open and select Resume upload to retry.",
    );
  }
}
