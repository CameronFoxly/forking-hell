const paths: Record<string, string> = {
  left: 'M6 2h2v2H6v2H4v4h2v2h2v2H6v-2H4v-2H2V6h2V4h2z M6 7h8v2H6z',
  right: 'M8 2h2v2h2v2h2v4h-2v2h-2v2H8v-2h2v-2h2V6h-2V4H8z M2 7h8v2H2z',
  branch: 'M1 0h4v1h1v4H5v1H1V5H0V1h1z M2 2v2h2V2z M1 10h4v1h1v4H5v1H1v-1H0v-4h1z M2 12v2h2v-2z M11 0h4v1h1v4h-1v1h-4V5h-1V1h1z M12 2v2h2V2z M2 5h2v6H2z M4 9h3V7h3V5h2v3h-3v3H4z',
  merge: 'M1 0h4v1h1v4H5v1H1V5H0V1h1z M2 2v2h2V2z M1 10h4v1h1v4H5v1H1v-1H0v-4h1z M2 12v2h2v-2z M11 5h4v1h1v4h-1v1h-4v-1h-1V6h1z M12 7v2h2V7z M2 5h2v6H2z M4 3h3v1h2v2h2v2H9V7H7V5H4z',
  jump: 'M7 1h2v2h2v2h2v2h-2V5H9v7H7V5H5v2H3V5h2V3h2z M2 13h12v2H2z',
};

export function installControlIcons(): void {
  for (const host of document.querySelectorAll<HTMLElement>('[data-icon]')) {
    const path = paths[host.dataset.icon!];
    if (!path) throw new Error(`Unknown control icon: ${host.dataset.icon}`);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('shape-rendering', 'crispEdges');
    const shape = document.createElementNS(svg.namespaceURI, 'path');
    shape.setAttribute('d', path);
    shape.setAttribute('fill', 'currentColor');
    svg.append(shape); host.append(svg);
  }
}
