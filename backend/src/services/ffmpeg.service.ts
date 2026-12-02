import { Container, Injectable } from '@decorators/di';
import { exec, execFile } from 'child_process';
import { basename, dirname } from 'path';
import { BadRequestError, UnprocessableError } from '../utilities/errors.util';

const OUTPUT_SAMPLE_RATE = 24000;
const LOUDNORM = 'loudnorm=I=-16:TP=-1.5:LRA=11';

@Injectable()
export class FfmpegService {
  async extractAudio(filePath: string) {
    if (filePath.length === 0) {
      throw new BadRequestError('No File Provided');
    }

    const result = await new Promise<string>((res, rej) => {
      const outputFile = this.replaceExtension(filePath);

      exec(
        `ffmpeg -i ${filePath} -acodec pcm_s16le -ac 2 ${outputFile}`,
        (error, stdout, stderr) => {
          if (error) {
            rej(error);
          }
          console.log(`stdout: ${stdout}`);
          console.error(`stderr: ${stderr}`);

          res(outputFile);
        }
      );
    });

    console.log(result);
    return result;
  }

  async convert(filePath: string, targetFormat?: string) {
    if (filePath.length === 0) {
      throw new BadRequestError('No File Provided');
    }

    const result = await new Promise<string>((res, rej) => {
      const outputFile = this.replaceExtension(filePath, targetFormat);

      exec(`ffmpeg -i ${filePath} ${outputFile}`, (error, stdout, stderr) => {
        if (error) {
          rej(error);
        }
        console.log(`stdout: ${stdout}`);
        console.error(`stderr: ${stderr}`);

        res(outputFile);
      });
    });

    console.log(result);
    return result;
  }

  /**
   * Concatenates audio segments (in order) into a single file with
   * `gapSeconds` of silence between segments. Output is always 24kHz mono. `bitrate` (e.g. `128k`) sets the audio bitrate for lossy outputs.
   * When `normalize` is set, each segment is loudness-normalized before
   * joining (so segments generated with different settings sit at the same
   * level) and a final single-pass loudnorm is applied to the joined result.
   * Returns the path of the created file.
   */
  async concat(
    inputs: string[],
    outputFile: string,
    options: { gapSeconds: number; normalize: boolean; bitrate?: string }
  ) {
    if (inputs.length === 0) {
      throw new BadRequestError('No Files Provided');
    }

    const { gapSeconds, normalize, bitrate } = options;

    const segments = inputs.map((_, i) => {
      const pad = gapSeconds > 0 && i < inputs.length - 1;
      return (
        `[${i}:a]aresample=${OUTPUT_SAMPLE_RATE},` +
        'aformat=sample_fmts=fltp:channel_layouts=mono' +
        // loudnorm upsamples internally, so resample back down afterwards
        (normalize ? `,${LOUDNORM},aresample=${OUTPUT_SAMPLE_RATE}` : '') +
        (pad ? `,apad=pad_dur=${gapSeconds}` : '') +
        `[s${i}]`
      );
    });

    const joined = inputs.map((_, i) => `[s${i}]`).join('');
    const tail = normalize ? `,${LOUDNORM}` : '';
    const filter =
      `${segments.join(';')};` +
      `${joined}concat=n=${inputs.length}:v=0:a=1${tail}[out]`;

    const args = ['-y', '-hide_banner', '-loglevel', 'error'];
    inputs.forEach((input) => args.push('-i', input));
    args.push(
      '-filter_complex',
      filter,
      '-map',
      '[out]',
      '-ar',
      `${OUTPUT_SAMPLE_RATE}`,
      '-ac',
      '1'
    );
    if (bitrate) args.push('-b:a', bitrate);
    args.push(outputFile);

    await new Promise<void>((res, rej) => {
      execFile('ffmpeg', args, (error, _stdout, stderr) => {
        if (error) {
          const err = new UnprocessableError(
            'Unable to process audio segments. Ensure all files are valid audio.'
          );
          err.details = { ffmpeg: stderr.trim().split('\n').slice(-5) };
          return rej(err);
        }
        res();
      });
    });

    return outputFile;
  }

  private replaceExtension(filename: string, extension = 'wav') {
    const base = basename(filename);
    const path = dirname(filename);

    const baseParts = base.split('.');

    // Remove the extension
    if (baseParts.length > 1) {
      baseParts.pop();
    }

    return `${path}/${baseParts.join('.')}.${extension}`;
  }
}

Container.provide([{ provide: 'FfmpegService', useClass: FfmpegService }]);
