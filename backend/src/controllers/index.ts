// Controllers manage HTTP requests coming to the system.  Create
// individual controller files in this directory, import them here
// and then add them to the array of controllers in the attach
// controllers method

import { attachControllers } from '@decorators/express';
import { Application } from 'express';
import { EntrypointController } from './entrypoint';
import { ConvertController } from './convert';
import { ConcatController } from './concat';

export default function (app: Application) {
  return attachControllers(app, [
    EntrypointController,
    ConvertController,
    ConcatController
  ]);
}
