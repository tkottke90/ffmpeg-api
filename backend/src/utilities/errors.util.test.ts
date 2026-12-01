import { expect } from 'chai';
import { BadRequestError, HTTPError, NotFoundError } from './errors.util';

describe('errors.util', () => {
  it('HTTPError stores the message and status code', () => {
    const error = new HTTPError('boom', 418);

    expect(error).to.be.instanceOf(Error);
    expect(error.message).to.equal('boom');
    expect(error.code).to.equal(418);
  });

  it('BadRequestError uses status 400', () => {
    expect(new BadRequestError('bad').code).to.equal(400);
  });

  it('NotFoundError uses status 404', () => {
    expect(new NotFoundError('missing').code).to.equal(404);
  });
});
