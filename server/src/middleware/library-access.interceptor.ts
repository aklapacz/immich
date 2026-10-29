import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import type { AuthRequest } from 'src/middleware/auth.guard.js';
import { libraryAccessContext } from 'src/utils/library-access.js';

@Injectable()
export class LibraryAccessInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const auth = context.switchToHttp().getRequest<AuthRequest>().user;
    return new Observable((subscriber) =>
      libraryAccessContext.run(auth!, () => {
        const subscription = next.handle().subscribe(subscriber);
        return () => subscription.unsubscribe();
      }),
    );
  }
}
