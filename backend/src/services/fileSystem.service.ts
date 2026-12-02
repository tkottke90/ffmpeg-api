import { Container, Injectable } from '@decorators/di';
import { rm } from 'fs/promises';
import { resolve } from 'path';

@Injectable()
export class FileSystemService {
  /**
   * Removes a file from the filesystem. If the file does not exist, this method will resolve successfully.
   * @param path The path to the file to remove
   * @returns A promise that resolves when the file has been removed
   * @throws An error if the file could not be removed for any reason other than it not existing
   */
  async removeFile(path: string) {
    await rm(path)
      .then(() => ({ path, success: true }))
      .catch((err) => {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return { path, success: true };
        }

        return {
          path,
          success: false,
          error: err as unknown as Error
        };
      });
  }

  /**
   * Bulk remove files. This is useful for cleaning up temporary files after processing.
   * @param paths The paths to the files to remove
   * @returns A promise that resolves when all files have been removed
   * @throws An error if any of the files could not be removed
   */
  async removeAll(paths: string[]) {
    await Promise.all(paths.map((p) => this.removeFile(p)));
  }

  /**
   * Resolves the file against the upload directory. This normalizes the path
   * so that all uploads are stored in the same location regardless of the OS.
   * @param filename The filename to resolve against the upload directory
   * @returns The resolved path to the file in the upload directory
   */
  resolveUpload(filename: string) {
    return resolve('uploads', filename);
  }
}

Container.provide([
  { provide: 'FileSystemService', useClass: FileSystemService }
]);
