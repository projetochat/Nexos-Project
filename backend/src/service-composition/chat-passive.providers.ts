import { Injectable } from "@nestjs/common";
import { MessagingHistoryImportService } from "../messaging/messaging-history-import.service";
import { MessagingServicePauseService } from "../messaging/messaging-service-pause.service";
import { MessagingMediaCleanupService } from "../messaging/messaging-media-cleanup.service";
/** Persist requests/retention in APIs; only the separately prepared owner executes them. */
@Injectable()
export class PassiveHistoryImportService extends MessagingHistoryImportService {
  protected override workerEnabled() {
    return false;
  }
}
@Injectable()
export class PassiveMessagingPauseService extends MessagingServicePauseService {
  protected override replayWorkerEnabled() {
    return false;
  }
}
@Injectable()
export class PassiveMessagingMediaCleanupService extends MessagingMediaCleanupService {
  override onApplicationBootstrap() {
    /* explicit processing remains available, no timer */
  }
}
