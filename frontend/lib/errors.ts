import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

// Friendly copy for Taskify.sol's custom errors — shown instead of the raw
// "execution reverted: NotApprovedVoter()" viem produces. Wording is a first
// pass; tweak freely, this is the only place it lives.
const KNOWN_CONTRACT_ERRORS: Record<string, string> = {
  AlreadyApplied: "You've already applied to this task.",
  AlreadyClaimed: "This reward has already been claimed.",
  AlreadyVoted: "You've already voted on this proposal.",
  CooldownActive: "That was changed recently. Wait for the cooldown to end (1 hour for your role, 1 day for your experience level).",
  DeadlineNotPassed: "This task's deadline hasn't passed yet.",
  DeadlinePassed: "This task's deadline has already passed.",
  DuplicateWinner: "The same winner was selected more than once.",
  ExperienceMismatch: "Your experience level doesn't match what this task requires.",
  InsufficientFunds: "There aren't enough funds available for this action.",
  InvalidAmount: "That amount isn't valid — check the minimum and try again.",
  InvalidAssignee: "That wallet isn't the assignee for this task.",
  InvalidDuration: "That work duration is outside the allowed range.",
  InvalidExperience: "That experience level isn't valid.",
  InvalidOwner: "That address can't be set as the person in charge.",
  InvalidRole: "That role isn't valid, or it's already your current role.",
  InvalidStatus: "This task isn't in the right state for that action.",
  InvalidToken: "That token isn't supported — use MUSD or MEZO.",
  InvalidTreasury: "That address can't be set as the treasury.",
  InvalidWave: "This round's bonus can't be claimed yet.",
  InvalidWinnerCount: "That winner count isn't valid for this task.",
  NoReward: "There's no reward available to claim.",
  NoStake: "You need real voting weight to do that.",
  NotApplied: "You haven't applied to this task.",
  NotApprovedVoter: "You're not on the approved voter list yet.",
  NotAuthorized: "You can't do that. You can't apply to, join or vote on your own task.",
  NotStranded: "These funds aren't stranded — nothing to claim.",
  TaskKindMismatch: "That action doesn't apply to this kind of task.",
  TaskNotFound: "That task doesn't exist.",
  UserAlreadyRegistered: "This wallet is already registered.",
  UserNotRegistered: "You need to register before doing that.",
  VotingClosed: "Voting has closed for this proposal.",
  VotingOpen: "Voting is still open for this proposal.",
  WaveNotFinished: "This round hasn't finished yet.",
  WinnerNotJoined: "That address never joined this task.",
};

// Turns a thrown error from a contract write (wagmi's writeContractAsync,
// via viem) into a short, user-facing sentence. Contract writes always throw
// real viem BaseError instances, not plain Error — so a bare
// `err instanceof Error` check always matches and always shows the raw,
// multi-line RPC/revert string. This walks the error chain for a decoded
// Solidity custom error first, falls back to viem's own human summary, and
// only reaches `fallback` for something truly unrecognized.
export function formatContractError(err: unknown, fallback: string): string {
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) {
      return "Cancelled.";
    }

    const revertError = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revertError instanceof ContractFunctionRevertedError) {
      const name = revertError.data?.errorName;
      if (name && KNOWN_CONTRACT_ERRORS[name]) return KNOWN_CONTRACT_ERRORS[name];
    }

    // viem's own summaries are written for developers ("Execution reverted…",
    // "gas required exceeds allowance…"), so only the plain ones get through.
    const short = err.shortMessage ?? "";
    if (/insufficient funds/i.test(short)) return "You need a little more BTC to cover the fee.";
    if (!short || /revert|execution|gas|nonce|rpc|0x|contract|abi|chain/i.test(short)) return fallback;
    return short;
  }

  if (err instanceof Error && err.message && err.message.length < 160 && !err.message.includes("0x")) {
    return err.message;
  }

  return fallback;
}
