async function uploadFiles(files, progress) {
  async function post(path, body, token = "start") {
    const response = await fetch("/api/uploads" + path, {
      method: "POST",
      headers: { "X-Relay": token },
      body,
    });
    const result = await response
      .json()
      .catch(() => ({ error: "Transfer service unavailable." }));
    if (!response.ok || result.error)
      throw Error(result.error || "Upload failed.");
    return result;
  }
  const { code, token, partSize } = await post(
    "",
    JSON.stringify(files.map(({ name, size }) => ({ name, size }))),
  );
  const data = new Blob(files);
  const parts = [];
  let next = 0,
    sent = 0;
  async function sendNext() {
    while (next < data.size) {
      const start = next;
      next += partSize;
      const index = start / partSize;
      const part = data.slice(start, next);
      for (let n = 0; ; n++) {
        try {
          parts[index] = await post(
            "/" + code + "/" + (index + 1),
            part,
            token,
          );
          break;
        } catch (err) {
          if (n >= 2) throw err;
          await new Promise((r) => setTimeout(r, 800 * (n + 1)));
        }
      }
      sent += part.size;
      progress(Math.floor((sent / data.size) * 99));
    }
  }
  await Promise.all([sendNext(), sendNext(), sendNext()]);
  return post("/" + code + "/complete", JSON.stringify(parts), token);
}
