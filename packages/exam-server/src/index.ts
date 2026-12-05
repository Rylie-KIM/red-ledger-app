// `pnpm --filter @redmule/exam-server dev` — local exam server for development. In the demo it runs on
// a remote box the coding agent can't read.
import { createApp } from "./app";
import { loadConfig } from "./config";

const config = loadConfig();
const { app } = createApp(config);
const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`[exam-server] listening on :${port} (${config.apiKeys.size} API key(s), ${config.nChunks} chunks, ${config.attemptsPerHour} attempts/hour)`);
});
