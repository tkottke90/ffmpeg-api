import express from 'express';
import { existsSync } from 'fs';
import path from 'path';
// Register DI providers explicitly. Controllers only use these as types, which
// transpilers without emitDecoratorMetadata (tsx/esbuild) strip, skipping registration.
import './services/ffmpeg.service';
import './services/fileSystem.service';
import controllers from './controllers';
import { HttpEventMiddleware } from './middleware';

// Built frontend, copied here by `bin/release.sh build-ui`. Resolves to
// backend/public in dev (src/app.ts) and dist/public when compiled (dist/src/app.js).
export const PUBLIC_DIR = path.resolve(__dirname, '../public');

const app = express();

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(HttpEventMiddleware);

// Static files go before the controllers so the UI owns `/`
app.use(express.static(PUBLIC_DIR));

// attachControllers registers routes asynchronously, so anything that must run
// after them (the SPA fallback) has to wait for it to resolve.
controllers(app).then(() => {
  // SPA fallback: deep links to client-side routes serve index.html.
  // Only unmatched GETs that accept HTML land here.
  app.get('*', (req, res, next) => {
    const indexFile = path.join(PUBLIC_DIR, 'index.html');
    if (
      !req.path.startsWith('/api/') &&
      req.accepts('html') &&
      existsSync(indexFile)
    ) {
      res.sendFile(indexFile);
    } else {
      next();
    }
  });
});

export default app;
