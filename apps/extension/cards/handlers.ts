/**
 * Helpers that turn suggestion-card actions into the local Chrome message
 * contract. OWNED BY ext-cards. No network calls, no AI/model code.
 */
import type { Issue } from '@quill/core';
import type { Message } from '@quill/extension/shared/messages';

/** Callbacks a suggestion card invokes when the user picks an action. */
export interface CardHandlers {
  /** Called with the exact replacement value chosen by the user. */
  onAccept: (value: string) => void;
  onIgnore: () => void;
  onAddToDictionary: () => void;
}

/** Sink for contract messages; keep it injectable so it is easy to test. */
export type SendMessage = (message: Message) => void;

function defaultSend(message: Message): void {
  // chrome.runtime is local extension messaging - never a network call.
  void chrome.runtime.sendMessage(message);
}

export interface ContractHandlerOptions {
  /** Message sink; defaults to chrome.runtime.sendMessage. */
  send?: SendMessage;
  /**
   * The contract has no "apply replacement" message: accepting a fix edits the
   * editor directly in the content script. Supply this callback to perform that
   * edit; it receives the chosen replacement value and the original issue.
   */
  applyReplacement?: (value: string, issue: Issue) => void;
}

/**
 * Build card handlers that send the contract messages for "ignore" and
 * "add to dictionary" and forward "accept" to the local replacement callback.
 */
export function createContractHandlers(
  issue: Issue,
  options: ContractHandlerOptions = {},
): CardHandlers {
  const send = options.send ?? defaultSend;

  return {
    onAccept(value: string): void {
      options.applyReplacement?.(value, issue);
    },
    onIgnore(): void {
      send({
        type: 'IGNORE_ISSUE',
        ruleId: issue.ruleId,
        start: issue.start,
        end: issue.end,
      });
    },
    onAddToDictionary(): void {
      send({ type: 'ADD_WORD', word: issue.original });
    },
  };
}
