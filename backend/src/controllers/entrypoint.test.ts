import { expect } from 'chai';
import { Server } from 'http';
import { AddressInfo } from 'net';
import pkg from '../../package.json';
import app from '../app';

describe('EntrypointController', () => {
  let server: Server;
  let baseUrl: string;

  before((done) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      done();
    });
  });

  after((done) => {
    server.close(() => done());
  });

  it('GET /api/v1 returns the current version', async () => {
    const res = await fetch(`${baseUrl}/api/v1`);
    expect(res.status).to.equal(200);
    expect(await res.json()).to.deep.equal({ version: `v${pkg.version}` });
  });

  it('unmatched /api routes 404 instead of serving the SPA', async () => {
    const res = await fetch(`${baseUrl}/api/v1/nope`, {
      headers: { accept: 'text/html' }
    });
    expect(res.status).to.equal(404);
  });
});
