import { NzModalService } from 'ng-zorro-antd/modal';
import { Observable, firstValueFrom } from 'rxjs';

/** Danger confirm that runs `run()` when accepted; success and failure are reported through the callbacks (errors are never swallowed). */
export function confirmDelete(
  modal: NzModalService,
  cfg: { title: string; content: string; okText: string; run: () => Observable<unknown>; onDone: () => void; onError: (message: string) => void },
): void {
  modal.confirm({
    nzTitle: cfg.title,
    nzContent: cfg.content,
    nzOkText: cfg.okText,
    nzOkDanger: true,
    nzOnOk: () => firstValueFrom(cfg.run()).then(cfg.onDone).catch((err) => cfg.onError(err?.error?.message || 'Delete failed')),
  });
}
