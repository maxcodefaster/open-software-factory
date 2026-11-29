export const voiceSlashCommand = {
  id: "voice",
  label: "Dictate with voice",
  command: "/voice",
  keywords: ["voice", "dictate", "mic", "microphone", "speak", "speech"],
} as const;

/** Only a slash command at a word boundary, before the caret, opens the block menu. */
export function documentSlash(textBeforeCaret: string) {
  const match = /(?:^|\s)\/([\p{L}\p{N}-]{0,40})$/u.exec(textBeforeCaret);
  if (!match) return;
  const query = match[1] ?? "";
  return { query, length: query.length + 1 };
}

export function filterDocumentBlocks<
  T extends { id: string; label: string; command?: string; keywords?: readonly string[] },
>(blocks: readonly T[], query: string): T[] {
  const search = query.trim().toLocaleLowerCase();
  if (!search) return [...blocks];
  return blocks.filter(
    (block) =>
      block.label.toLocaleLowerCase().includes(search) ||
      block.id.toLocaleLowerCase().includes(search) ||
      block.command?.slice(1).toLocaleLowerCase().includes(search) ||
      block.keywords?.some((keyword) => keyword.toLocaleLowerCase().includes(search)),
  );
}
