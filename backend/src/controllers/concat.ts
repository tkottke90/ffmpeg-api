import { Controller, Next, Response, Request, Post } from '@decorators/express';
import express from 'express';
import { Inject } from '@decorators/di';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { API_PREFIX } from './api-prefix';
import { FfmpegService } from '../services/ffmpeg.service';
import { UploadAudioSegments } from '../middleware/multer.middleware';
import { BadRequestError } from '../utilities/errors.util';
import { formatZodError } from '../utilities/zod.util';
import { FileSystemService } from '../services/fileSystem.service';
import { LoggerService } from '../services';

const FORMATS: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4'
};

const MAX_GAP_SECONDS = 30;
const MIN_BITRATE_K = 8;
const MAX_BITRATE_K = 320;
const LOSSLESS_FORMATS = ['wav', 'flac'];
// libvorbis refuses higher rates at the fixed 24 kHz mono output
const MAX_FORMAT_BITRATE_K: Record<string, number> = { ogg: 90 };

// Accepts `128`, `128k` or `128kbps` (case-insensitive); normalized to `128k`
const bitrateSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}(k|kbps)?$/i, 'bitrate must look like "128k"')
  .transform((v) => parseInt(v, 10))
  .refine((n) => n >= MIN_BITRATE_K && n <= MAX_BITRATE_K, {
    message: `bitrate must be between ${MIN_BITRATE_K}k and ${MAX_BITRATE_K}k`
  })
  .transform((n) => `${n}k`)
  .default('60k');

const concatSchema = z
  .object({
    // Number('') is 0, so an empty form field is mapped to "omitted" first
    gapSeconds: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z
        .number({ coerce: true })
        .min(0, {
          message: `gapSeconds must be between 0 and ${MAX_GAP_SECONDS}`
        })
        .max(MAX_GAP_SECONDS, {
          message: `gapSeconds must be between 0 and ${MAX_GAP_SECONDS}`
        })
        .default(0.7)
    ),
    outputFormat: z
      .enum(Object.keys(FORMATS) as [string, ...string[]])
      .default('mp3'),
    // z.coerce.boolean() treats every non-empty string as true ("false" too),
    // so form values are mapped explicitly
    normalize: z.preprocess(
      (v) => {
        if (typeof v !== 'string') return v;
        const s = v.trim().toLowerCase();
        if (s === '') return undefined;
        if (s === 'true') return true;
        if (s === 'false') return false;
        return v;
      },
      z
        .boolean({
          invalid_type_error: 'normalize must be true or false',
          required_error: 'normalize is required'
        })
        .default(true)
    ),
    bitrate: bitrateSchema
  })
  .passthrough();

function parseBitrate(value: unknown, format: string) {
  // Empty field behaves like an omitted one
  const result = bitrateSchema.safeParse(value === '' ? undefined : value);
  if (!result.success) {
    const { message, fields } = formatZodError(result.error, 'bitrate');
    throw new BadRequestError(message, fields);
  }

  // Lossless formats have no bitrate to set, so the field is ignored
  if (!result.data || LOSSLESS_FORMATS.includes(format)) return undefined;

  const max = MAX_FORMAT_BITRATE_K[format];
  if (max && parseInt(result.data, 10) > max) {
    throw new BadRequestError(
      `bitrate for ${format} output can be at most ${max}k`
    );
  }
  return result.data;
}

@Controller(`${API_PREFIX}/concat`)
export class ConcatController {
  constructor(
    @Inject('FfmpegService') private readonly ffmpeg: FfmpegService,
    @Inject('FileSystemService') private readonly fileSystem: FileSystemService
  ) {}

  // Multipart form: `audio` (repeated, ordered), optional `gapSeconds`
  // (default 0.7), `outputFormat` (default mp3), `normalize` (default true),
  // `bitrate` (e.g. `128k`; lossy formats only, default encoder bitrate)
  @Post('/', [UploadAudioSegments])
  async concat(
    @Request() req: express.Request,
    @Response() res: express.Response,
    @Next() next: express.NextFunction
  ) {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const cleanup = [...files.map((f) => f.path)];
    let output = '';

    try {
      if (files.length === 0) {
        throw new BadRequestError(
          'No audio segments provided. Send one or more files with the key audio'
        );
      }

      const parsedBody = concatSchema.safeParse(req.body);
      if (!parsedBody.success) {
        const { message, fields } = formatZodError(parsedBody.error);
        throw new BadRequestError(message, fields);
      }

      const format = parsedBody.data.outputFormat;
      output = this.fileSystem.resolveUpload(`${randomUUID()}.${format}`);
      cleanup.push(output);

      await this.ffmpeg.concat(
        files.map((f) => f.path),
        output,
        {
          gapSeconds: parsedBody.data.gapSeconds,
          normalize: parsedBody.data.normalize,
          bitrate: parseBitrate(req.body?.bitrate, format)
        }
      );

      res.type(FORMATS[format]);
      res.sendFile(output, (err) => {
        if (err) next(err);
        void this.cleanupPaths(cleanup);
      });
    } catch (error) {
      await this.cleanupPaths(cleanup);
      next(error);
    }
  }

  private async cleanupPaths(paths: string[]) {
    try {
      await this.fileSystem.removeAll(paths);
      LoggerService.log('info', 'Removed temporary files', { files: paths });
    } catch (rmErr) {
      LoggerService.error(rmErr as unknown as Error);
    }
  }
}
