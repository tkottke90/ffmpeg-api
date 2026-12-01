import express from 'express';
// Register DI providers explicitly. Controllers only use these as types, which
// transpilers without emitDecoratorMetadata (tsx/esbuild) strip, skipping registration.
import './services/ffmpeg.service';
import './services/fileSystem.service';
import controllers from './controllers';
import { HttpEventMiddleware } from './middleware';

const app = express();

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

app.use(HttpEventMiddleware);

controllers(app);

export default app;
