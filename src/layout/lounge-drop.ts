import {
  coversHalfOfTarget,
  isWindowCenterInside,
  type StationGeometry,
  type WindowBounds,
} from "@nyssance/atlas/station"

// macOS reports each window's global point coordinates multiplied by its own backing scale.
export function droppedInLounge(bounds: WindowBounds, station: StationGeometry, scaleRatio = 1) {
  const pet = {
    x: bounds.x * scaleRatio,
    y: bounds.y * scaleRatio,
    width: bounds.width * scaleRatio,
    height: bounds.height * scaleRatio,
  }
  return isWindowCenterInside(pet, station.pane) || coversHalfOfTarget(pet, station.nest)
}
