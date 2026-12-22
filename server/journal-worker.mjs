// The journal's own server, on a thread: building a day reads git and transcripts synchronously.
import { parentPort, workerData } from 'node:worker_threads';
import { timeZoneOf } from '../plugins/claudar-journal/src/build.mjs';
import { startServer } from '../plugins/claudar-journal/src/server.mjs';

const server = await startServer({ port: 0, timeZone: timeZoneOf(), secret: workerData.secret });
parentPort.postMessage(server.address().port);
