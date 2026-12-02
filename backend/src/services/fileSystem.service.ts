import { Container, Injectable } from '@decorators/di';
import { rm } from 'fs/promises';
import { resolve, sep } from 'path';
import { BadRequestError } from '../utilities/errors.util';

const UPLOAD_DIR = 'uploads';

@Injectable()
export class FileSystemService {
  /**
   * Removes a file from the filesystem. If the file does not exist, this method will resolve successfully.
   * @param path The path to the file to remove
   * @returns A promise that resolves when the file has been removed
   * @throws An error if the file could not be removed for any reason other than it not existing
   */
  async removeFile(path: string): Promise<void> {
    try {
      await rm(path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return;
      }
      throw err;
    }
  }

  /**
   * Bulk remove files. This is useful for cleaning up temporary files after processing.
   * Every removal is attempted even if some fail.
   * @param paths The paths to the files to remove
   * @returns A promise that resolves when all files have been removed
   * @throws The first error encountered if any of the files could not be removed
   */
  async removeAll(paths: string[]): Promise<void> {
    const results = await Promise.allSettled(
      paths.map((p) => this.removeFile(p))
    );
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) {
      throw (failed as PromiseRejectedResult).reason;
    }
  }

  /**
   * Resolves the file against the upload directory. This normalizes the path
   * so that all uploads are stored in the same location regardless of the OS.
   * @param filename The filename to resolve against the upload directory
   * @returns The resolved path to the file in the upload directory
   * @throws A BadRequestError if the resolved path is not inside the upload directory
   */
  resolveUpload(filename: string) {
    const base = resolve(UPLOAD_DIR);
    const resolved = resolve(base, filename);

    if (!resolved.startsWith(base + sep)) {
      throw new BadRequestError('Path escapes the upload directory');
    }

    return resolved;
  }
}

Container.provide([
  { provide: 'FileSystemService', useClass: FileSystemService }
]);
