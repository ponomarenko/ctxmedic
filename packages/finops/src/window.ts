/**
 * How long a tool result stays in context (ADR-039): from the step it arrived until the next compaction, or the end
 * of the session. Shared by the session-waste trackers so their carried costs agree.
 */
export interface Copy {
  tokens: number;
  /** The session's step count when the copy arrived. */
  step: number;
  /** Compactions before it; a compaction logged at the same step count as a result is still ordered right. */
  epoch: number;
}

export class ContextWindow {
  /** Steps at which the context was compacted, in order. */
  private compactions: number[] = [];

  compacted(step: number) {
    this.compactions.push(step);
  }

  copy(tokens: number, step: number): Copy {
    return { tokens, step, epoch: this.compactions.length };
  }

  /** Steps a copy stays in context. */
  stays(c: Copy, totalSteps: number) {
    return Math.max(0, (this.compactions[c.epoch] ?? totalSteps) - c.step);
  }

  /** Token-steps the copies stay in context. */
  carried(copies: Copy[], totalSteps: number) {
    return copies.reduce((n, c) => n + c.tokens * this.stays(c, totalSteps), 0);
  }
}
