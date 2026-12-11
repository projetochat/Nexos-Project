/** Transport receipt only. CONFIRMED does not prove ownership, domain safety or delivery.
 * The caller owns verification of the exact job/transition and must keep shutdown
 * pending while completion is unresolved. No retries, queries, timers or logging.
 */
export type DeferralReceiptState = "IDLE" | "MOVING" | "PENDING_VERIFICATION" | "CONFIRMED";
export class DeferralReceiptCoordinator {
  private current: DeferralReceiptState = "IDLE";
  private completion?: Promise<void>;
  private finish?: () => void;
  constructor(private readonly moveOnce: () => Promise<void>) {}
  get state(): DeferralReceiptState {
    return this.current;
  }
  start(): Promise<void> {
    if (this.completion) return this.completion;
    this.current = "MOVING";
    this.completion = new Promise<void>((resolve) => {
      this.finish = resolve;
    });
    try {
      this.moveOnce().then(
        () => this.confirm(),
        () => {
          this.current = "PENDING_VERIFICATION";
        },
      );
    } catch {
      this.current = "PENDING_VERIFICATION";
    }
    return this.completion;
  }
  /** Explicit caller attestation, NOT an authenticated proof constructed here.
   * Call only after independently establishing the exact transition's receipt.
   * An unknown/active job or failed query is not a confirmation.
   */
  confirmAfterTrustedVerification(): boolean {
    if (this.current !== "PENDING_VERIFICATION") return false;
    this.confirm();
    return true;
  }
  private confirm(): void {
    this.current = "CONFIRMED";
    this.finish?.();
  }
}
