/* eslint-disable prettier/prettier */
import { Request, Response } from 'express';
import { MulterError } from 'multer';
import { ErrorMiddleware, ERROR_MIDDLEWARE } from '@decorators/express';
import { Injectable, Container } from '@decorators/di';
import LoggerService from '../services/logger.service';
import { HTTPError } from '../utilities/errors.util';

@Injectable()
class ServerErrorMiddleware implements ErrorMiddleware {
  public use(error: Error, request: Request, response: Response) {
    LoggerService.error(error);

    if (error instanceof MulterError) {
      // Upload problems (unexpected field, too many files, ...) are client errors
      response
        .status(400)
        .json({ message: error.message, details: error.field });
    } else if (error instanceof HTTPError) {
      response
        .status(error.code)
        .json({ message: error.message, details: error.details });
    } else {
      response
        .status(500)
        .json({ message: 'Server Error', details: error.message });
    }
  }
}

Container.provide([
  { provide: ERROR_MIDDLEWARE, useClass: ServerErrorMiddleware }
]);
