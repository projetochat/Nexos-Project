/** Local admission only. Callers must connect this gate to every producer/effect boundary. */
export type OwnershipAdmissionTicket = Readonly<{ token: symbol }>;
export type OwnershipAdmissionBlockReason =
  | "OWNERSHIP_LOST"
  | "CLOSED"
  | "EXPIRED"
  | "CLOCK_INVALID";

export class OwnershipAdmission {
  private readonly blockedListeners = new Set<{
    listener: (reason: OwnershipAdmissionBlockReason) => unknown;
  }>();
  private deadline: number | undefined;
  private lastClock: number | undefined;
  private terminal: OwnershipAdmissionBlockReason | undefined;
  private pending:
    | { ticket: OwnershipAdmissionTicket; startedAt: number; acquisition: boolean }
    | undefined;

  constructor(
    private readonly now: () => number,
    private readonly ttlMs: number,
    private readonly safetyMarginMs: number,
  ) {
    if (
      !Number.isSafeInteger(ttlMs) ||
      !Number.isSafeInteger(safetyMarginMs) ||
      ttlMs <= 0 ||
      safetyMarginMs <= 0 ||
      safetyMarginMs >= ttlMs
    )
      throw Error("OWNERSHIP_ADMISSION_INVALID_BUDGET");
  }

  beginAcquisition(): OwnershipAdmissionTicket {
    if (this.deadline !== undefined || this.pending || this.terminal)
      throw Error("OWNERSHIP_ADMISSION_ACQUISITION_NOT_ALLOWED");
    return this.begin(true);
  }

  beginRenewal(): OwnershipAdmissionTicket {
    this.assertCanStartWork();
    if (this.pending) throw Error("OWNERSHIP_ADMISSION_OPERATION_PENDING");
    return this.begin(false);
  }

  /** Confirm only after the complete acquisition/renewal transaction is acknowledged. */
  confirm(ticket: OwnershipAdmissionTicket): boolean {
    const operation = this.pending;
    if (!operation || operation.ticket !== ticket || this.terminal) return false;
    const current = this.readClock();
    if (current === undefined) return false;
    // A late renewal cannot bridge a gap in locally proven ownership.
    if (!operation.acquisition && !this.validAt(current)) return false;
    const candidate = operation.startedAt + this.ttlMs - this.safetyMarginMs;
    if (
      !Number.isFinite(candidate) ||
      candidate > Number.MAX_SAFE_INTEGER ||
      current >= candidate
    ) {
      this.block("EXPIRED");
      return false;
    }
    this.deadline = candidate;
    this.pending = undefined;
    return true;
  }

  /** A transient failure does not extend ownership; this method itself never retries. */
  fail(ticket: OwnershipAdmissionTicket, lost = false): void {
    if (this.pending?.ticket !== ticket || this.terminal) return;
    this.pending = undefined;
    if (lost) this.block("OWNERSHIP_LOST");
    else this.canStartWork();
  }

  /** Observer only: notification is not confirmation of processor pause or drain. */
  onBlocked(listener: (reason: OwnershipAdmissionBlockReason) => unknown): () => void {
    const entry = { listener };
    if (this.terminal) this.notifyBlocked(listener, this.terminal);
    else this.blockedListeners.add(entry);
    return () => {
      this.blockedListeners.delete(entry);
    };
  }

  block(reason: OwnershipAdmissionBlockReason): void {
    if (this.terminal) return;
    this.terminal = reason;
    this.pending = undefined;
    for (const entry of [...this.blockedListeners]) {
      if (!this.blockedListeners.delete(entry)) continue;
      this.notifyBlocked(entry.listener, reason);
    }
  }

  private notifyBlocked(
    listener: (reason: OwnershipAdmissionBlockReason) => unknown,
    reason: OwnershipAdmissionBlockReason,
  ): void {
    try {
      // An accidental async observer must not create an unhandled rejection; never await it.
      void Promise.resolve(listener(reason)).catch(() => undefined);
    } catch {
      /* An observer cannot reopen admission or prevent other notifications. */
    }
  }

  canStartWork(): boolean {
    const current = this.readClock();
    return current !== undefined && this.validAt(current);
  }

  assertCanStartWork(): void {
    if (!this.canStartWork()) throw Error("PROCESSOR_ADMISSION_BLOCKED");
  }

  get blockReason(): OwnershipAdmissionBlockReason | undefined {
    this.canStartWork();
    return this.terminal;
  }

  private begin(acquisition: boolean): OwnershipAdmissionTicket {
    const startedAt = this.readClock();
    if (startedAt === undefined || this.terminal || (!acquisition && !this.validAt(startedAt)))
      throw Error("PROCESSOR_ADMISSION_BLOCKED");
    const ticket = Object.freeze({ token: Symbol("ownership-operation") });
    this.pending = { ticket, startedAt, acquisition };
    return ticket;
  }

  private readClock(): number | undefined {
    if (this.terminal) return undefined;
    let current: number;
    try {
      current = this.now();
    } catch {
      this.block("CLOCK_INVALID");
      return undefined;
    }
    if (
      !Number.isFinite(current) ||
      current < 0 ||
      current > Number.MAX_SAFE_INTEGER ||
      (this.lastClock !== undefined && current < this.lastClock)
    ) {
      this.block("CLOCK_INVALID");
      return undefined;
    }
    this.lastClock = current;
    return current;
  }

  private validAt(current: number): boolean {
    if (this.terminal || this.deadline === undefined) return false;
    if (current >= this.deadline) {
      this.block("EXPIRED");
      return false;
    }
    return true;
  }
}

export type ProcessorAdmission = Pick<OwnershipAdmission, "canStartWork" | "onBlocked" | "block">;
