export type ResultsBounds = { left: number; top: number; width: number; height: number };

export function fitResultsPanel(game: ResultsBounds, visible: ResultsBounds, touch: boolean): ResultsBounds | null {
  const left = Math.max(game.left, visible.left), top = Math.max(game.top, visible.top);
  const width = Math.max(0, Math.min(game.left + game.width, visible.left + visible.width) - left);
  const height = Math.max(0, Math.min(game.top + game.height, visible.top + visible.height) - top);
  if (width >= 600 && (!touch || height >= 300)) return null;
  const margin = Math.min(12, width / 4, height / 4);
  const panelWidth = Math.min(560, width - margin * 2), panelHeight = Math.min(600, height - margin * 2);
  return { left: left - game.left + (width - panelWidth) / 2, top: top - game.top + (height - panelHeight) / 2,
    width: panelWidth, height: panelHeight };
}
