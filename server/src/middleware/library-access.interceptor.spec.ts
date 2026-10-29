import { Observable, firstValueFrom } from 'rxjs';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { LibraryAccessInterceptor } from 'src/middleware/library-access.interceptor.js';
import { libraryAccessContext } from 'src/utils/library-access.js';
import { authStub } from 'test/fixtures/auth.stub.js';

it('keeps the authenticated identity across asynchronous subscriptions without leaking into another request', async () => {
  const interceptor = new LibraryAccessInterceptor();
  const auth = authStub.admin;
  const context = { switchToHttp: () => ({ getRequest: () => ({ user: auth }) }) } as unknown as ExecutionContext;
  const next: CallHandler = {
    handle: () =>
      new Observable((subscriber) => {
        setTimeout(() => {
          subscriber.next(libraryAccessContext.getStore());
          subscriber.complete();
        }, 1);
      }),
  };
  expect(await firstValueFrom(interceptor.intercept(context, next))).toBe(auth);
  expect(libraryAccessContext.getStore()).toBeUndefined();
});
