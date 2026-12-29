// Shared icon set: Phosphor, duotone. Every icon takes an optional `size`.

import { LockKey as PhLock, ShieldCheck as PhShield, Code as PhCode, GithubLogo as PhGithub, ArrowRight as PhArrow, Check as PhCheck, Coins as PhCoins, UsersThree as PhUsers, Scales as PhVote, CurrencyBtc as PhBitcoin, MagnifyingGlass as PhSearch, ClipboardText as PhClipboard, Copy as PhCopy, Trophy as PhTrophy, Bank as PhLandmark, ListChecks as PhBallot, Megaphone as PhMegaphone, Target as PhTarget, GearSix as PhSettings, HandPalm as PhHandRaised, Waves as PhWaves, PaperPlaneTilt as PhSend, PencilSimple as PhEdit, User as PhUser, Medal as PhAward, Warning as PhAlertTriangle, Briefcase as PhBriefcase, Image as PhImage, Bell as PhBell, Lightning as PhZap, LinkSimple as PhLink, GraduationCap as PhGraduationCap, Hourglass } from "@phosphor-icons/react/dist/ssr";

interface IconProps {
  size?: number;
}

export function IconLock({ size = 18 }: IconProps) {
  return <PhLock size={size} weight="duotone" />;
}

export function IconShield({ size = 18 }: IconProps) {
  return <PhShield size={size} weight="duotone" />;
}

export function IconCode({ size = 18 }: IconProps) {
  return <PhCode size={size} weight="duotone" />;
}

export function IconGithub({ size = 18 }: IconProps) {
  return <PhGithub size={size} weight="fill" />;
}

export function IconArrow({ size = 16 }: IconProps) {
  return <PhArrow size={size} weight="bold" />;
}

export function IconCheck({ size = 14 }: IconProps) {
  return <PhCheck size={size} weight="bold" />;
}

export function IconCoins({ size = 20 }: IconProps) {
  return <PhCoins size={size} weight="duotone" />;
}

export function IconUsers({ size = 20 }: IconProps) {
  return <PhUsers size={size} weight="duotone" />;
}

export function IconVote({ size = 20 }: IconProps) {
  return <PhVote size={size} weight="duotone" />;
}

export function IconBitcoin({ size = 20 }: IconProps) {
  return <PhBitcoin size={size} weight="duotone" />;
}

export function IconSearch({ size = 18 }: IconProps) {
  return <PhSearch size={size} weight="duotone" />;
}

export function IconClipboard({ size = 18 }: IconProps) {
  return <PhClipboard size={size} weight="duotone" />;
}

export function IconCopy({ size = 18 }: IconProps) {
  return <PhCopy size={size} weight="duotone" />;
}

export function IconTrophy({ size = 18 }: IconProps) {
  return <PhTrophy size={size} weight="duotone" />;
}

export function IconLandmark({ size = 18 }: IconProps) {
  return <PhLandmark size={size} weight="duotone" />;
}

export function IconBallot({ size = 18 }: IconProps) {
  return <PhBallot size={size} weight="duotone" />;
}

export function IconMegaphone({ size = 18 }: IconProps) {
  return <PhMegaphone size={size} weight="duotone" />;
}

export function IconTarget({ size = 18 }: IconProps) {
  return <PhTarget size={size} weight="duotone" />;
}

export function IconSettings({ size = 18 }: IconProps) {
  return <PhSettings size={size} weight="duotone" />;
}

export function IconHandRaised({ size = 18 }: IconProps) {
  return <PhHandRaised size={size} weight="duotone" />;
}

export function IconWaves({ size = 18 }: IconProps) {
  return <PhWaves size={size} weight="duotone" />;
}

export function IconSend({ size = 18 }: IconProps) {
  return <PhSend size={size} weight="duotone" />;
}

export function IconEdit({ size = 18 }: IconProps) {
  return <PhEdit size={size} weight="duotone" />;
}

export function IconUser({ size = 18 }: IconProps) {
  return <PhUser size={size} weight="duotone" />;
}

export function IconAward({ size = 18 }: IconProps) {
  return <PhAward size={size} weight="duotone" />;
}

export function IconAlertTriangle({ size = 18 }: IconProps) {
  return <PhAlertTriangle size={size} weight="duotone" />;
}

export function IconHourglass({ size = 18 }: IconProps) {
  return <Hourglass size={size} weight="duotone" aria-hidden="true" />;
}

export function IconBriefcase({ size = 18 }: IconProps) {
  return <PhBriefcase size={size} weight="duotone" />;
}

export function IconImage({ size = 18 }: IconProps) {
  return <PhImage size={size} weight="duotone" />;
}

export function IconMedal({ size = 18, color = "currentColor" }: IconProps & { color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="15" r="6" />
      <circle cx="12" cy="15" r="2.5" fill={color} stroke="none" />
      <path d="M9 10 6 2M15 10l3-8M6 2h3l3 3 3-3h3" />
    </svg>
  );
}

export function IconBell({ size = 18 }: IconProps) {
  return <PhBell size={size} weight="duotone" />;
}

export function IconZap({ size = 18 }: IconProps) {
  return <PhZap size={size} weight="duotone" />;
}

export function IconLink({ size = 18 }: IconProps) {
  return <PhLink size={size} weight="duotone" />;
}

export function IconGraduationCap({ size = 18 }: IconProps) {
  return <PhGraduationCap size={size} weight="duotone" />;
}

// Animated loading indicator — pairs with the .icon-spin keyframe in
// globals.css. Used as LoadingState's default icon instead of an emoji.
export function IconSpinner({ size = 18 }: IconProps) {
  return (
    <svg className="icon-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M12 3a9 9 0 1 0 9 9" opacity="0.85" />
    </svg>
  );
}
