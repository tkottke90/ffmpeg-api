import { expect } from 'chai';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import sinon from 'sinon';
import { BadRequestError } from '../utilities/errors.util';
import { FileSystemService } from './fileSystem.service';

const TestTypes = {
  UNIT: '[unit]',
  ORCHESTRATION: '[orchestration]'
} as const;

async function rejectionOf(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (err) {
    return err as NodeJS.ErrnoException;
  }
  return undefined;
}

describe('FileSystemService', () => {
  let service: FileSystemService;
  let dir: string;

  beforeEach(() => {
    service = new FileSystemService();
    dir = mkdtempSync(join(tmpdir(), 'fs-service-'));
  });

  afterEach(() => {
    sinon.restore();
    rmSync(dir, { recursive: true, force: true });
  });

  describe('resolveUpload', () => {
    const uploads = resolve('uploads');

    it(`should return an absolute path inside the uploads directory ${TestTypes.UNIT}`, () => {
      expect(service.resolveUpload('a.mp3')).to.equal(join(uploads, 'a.mp3'));
    });

    it(`should normalize a ./-prefixed filename ${TestTypes.UNIT}`, () => {
      expect(service.resolveUpload('./a.mp3')).to.equal(join(uploads, 'a.mp3'));
    });

    it(`should allow nested paths that stay inside uploads ${TestTypes.UNIT}`, () => {
      expect(service.resolveUpload('sub/a.mp3')).to.equal(
        join(uploads, 'sub', 'a.mp3')
      );
    });

    it(`should allow ../ segments that stay inside uploads ${TestTypes.UNIT}`, () => {
      expect(service.resolveUpload('sub/../a.mp3')).to.equal(
        join(uploads, 'a.mp3')
      );
    });

    it(`should throw BadRequestError when filename traverses above uploads ${TestTypes.UNIT}`, () => {
      expect(() => service.resolveUpload('../secret.txt')).to.throw(
        BadRequestError
      );
    });

    it(`should throw BadRequestError for deep traversal ${TestTypes.UNIT}`, () => {
      expect(() => service.resolveUpload('a/../../../etc/passwd')).to.throw(
        BadRequestError
      );
    });

    it(`should throw BadRequestError for an absolute path outside uploads ${TestTypes.UNIT}`, () => {
      expect(() => service.resolveUpload('/etc/passwd')).to.throw(
        BadRequestError
      );
    });

    it(`should throw BadRequestError for a sibling directory sharing the uploads prefix ${TestTypes.UNIT}`, () => {
      expect(() => service.resolveUpload('../uploads-evil/a.mp3')).to.throw(
        BadRequestError
      );
    });

    it(`should throw BadRequestError for an empty filename ${TestTypes.UNIT}`, () => {
      expect(() => service.resolveUpload('')).to.throw(BadRequestError);
    });

    it(`should throw BadRequestError when filename resolves to the uploads directory itself ${TestTypes.UNIT}`, () => {
      expect(() => service.resolveUpload('.')).to.throw(BadRequestError);
    });
  });

  describe('removeFile', () => {
    it(`should delete an existing file ${TestTypes.UNIT}`, async () => {
      const file = join(dir, 'a.txt');
      writeFileSync(file, 'x');

      await service.removeFile(file);

      expect(existsSync(file)).to.equal(false);
    });

    it(`should resolve without error when the file does not exist ${TestTypes.UNIT}`, async () => {
      const err = await rejectionOf(service.removeFile(join(dir, 'nope.txt')));

      expect(err, 'ENOENT should be tolerated').to.equal(undefined);
    });

    it(`should resolve with undefined ${TestTypes.UNIT}`, async () => {
      const file = join(dir, 'a.txt');
      writeFileSync(file, 'x');

      expect(await service.removeFile(file)).to.equal(undefined);
    });

    it(`should reject when the path is a directory ${TestTypes.UNIT}`, async () => {
      const sub = join(dir, 'sub');
      mkdirSync(sub);

      const err = await rejectionOf(service.removeFile(sub));

      expect(err, 'non-ENOENT errors must propagate').to.be.instanceOf(Error);
      expect(err?.code).to.equal('ERR_FS_EISDIR');
      expect(existsSync(sub)).to.equal(true);
    });

    it(`should resolve when the path is an empty string (treated as ENOENT) ${TestTypes.UNIT}`, async () => {
      expect(await rejectionOf(service.removeFile(''))).to.equal(undefined);
    });
  });

  describe('removeAll', () => {
    it(`should call removeFile once per path with that path ${TestTypes.ORCHESTRATION}`, async () => {
      const stub = sinon.stub(service, 'removeFile').resolves();

      await service.removeAll(['a', 'b', 'c']);

      expect(stub.args).to.deep.equal([['a'], ['b'], ['c']]);
    });

    it(`should not call removeFile for an empty list ${TestTypes.ORCHESTRATION}`, async () => {
      const stub = sinon.stub(service, 'removeFile').resolves();

      await service.removeAll([]);

      expect(stub.called).to.equal(false);
    });

    it(`should reject with the removeFile error when one removal fails ${TestTypes.ORCHESTRATION}`, async () => {
      const failure = new Error('boom');
      sinon
        .stub(service, 'removeFile')
        .callsFake((p) =>
          p === 'bad' ? Promise.reject(failure) : Promise.resolve()
        );

      const err = await rejectionOf(service.removeAll(['a', 'bad', 'c']));

      expect(err).to.equal(failure);
    });

    it(`should still attempt every path when one removal fails ${TestTypes.ORCHESTRATION}`, async () => {
      const stub = sinon
        .stub(service, 'removeFile')
        .callsFake((p) =>
          p === 'a' ? Promise.reject(new Error('x')) : Promise.resolve()
        );

      await rejectionOf(service.removeAll(['a', 'b', 'c']));

      expect(stub.args).to.deep.equal([['a'], ['b'], ['c']]);
    });

    it(`should delete all existing files ${TestTypes.UNIT}`, async () => {
      const files = ['a', 'b'].map((n) => join(dir, n));
      files.forEach((f) => writeFileSync(f, 'x'));

      await service.removeAll(files);

      expect(files.map((f) => existsSync(f))).to.deep.equal([false, false]);
    });

    it(`should resolve for an empty list ${TestTypes.UNIT}`, async () => {
      expect(await service.removeAll([])).to.equal(undefined);
    });

    it(`should resolve when some files are missing and remove the rest ${TestTypes.UNIT}`, async () => {
      const real = join(dir, 'real');
      writeFileSync(real, 'x');

      await service.removeAll([join(dir, 'missing'), real]);

      expect(existsSync(real)).to.equal(false);
    });

    it(`should reject when a path is a directory ${TestTypes.UNIT}`, async () => {
      const sub = join(dir, 'sub');
      mkdirSync(sub);

      const err = await rejectionOf(service.removeAll([sub]));

      expect(err?.code).to.equal('ERR_FS_EISDIR');
    });
  });
});
