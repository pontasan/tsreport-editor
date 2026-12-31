export const EDITOR_ZOOM_LEVELS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5] as const

export function fitEditorPage(paperWidth: number, paperHeight: number, availableWidth: number, availableHeight: number) {
    return Math.min(availableWidth / paperWidth, availableHeight / paperHeight)
}

export function stepEditorZoom(zoom: number, direction: -1 | 1): number {
    // A fitted page can fall anywhere between two manual levels.
    for (let i = direction > 0 ? 0 : EDITOR_ZOOM_LEVELS.length - 1; i >= 0 && i < EDITOR_ZOOM_LEVELS.length; i += direction) {
        const level = EDITOR_ZOOM_LEVELS[i]
        if (direction > 0 ? level > zoom : level < zoom) return level
    }
    return zoom
}
