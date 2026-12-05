type Point = Readonly<{x:number;y:number;z:number}>;
type Position = Readonly<{x:number;z:number}>;

/** The three frame block positions come from the commissioned monument. The border is half open. */
export function projectWallMarker(northwest:Point, northeast:Point, southwest:Point, border:Position, point:Position) {
  const col=(point.x-border.x+1024)/256, row=(point.z-border.z+1024)/256;
  if (!(col>=0 && col<8 && row>=0 && row<8)) return undefined;
  const rightX=(northeast.x-northwest.x)/7, rightZ=(northeast.z-northwest.z)/7;
  if (northeast.y!==northwest.y || southwest.y!==northwest.y-7 ||
      southwest.x!==northwest.x || southwest.z!==northwest.z ||
      !Number.isInteger(rightX) || !Number.isInteger(rightZ) || Math.abs(rightX)+Math.abs(rightZ)!==1) {
    throw Error('Expected a vertical eight-by-eight commissioned map wall');
  }
  // A south-facing frame lies near the north side of its block. Rotate that face with the wall.
  const faceOffset=-0.38;
  return {
    x:northwest.x+.5+(col-.5)*rightX-faceOffset*rightZ,
    y:northwest.y+1-row,
    z:northwest.z+.5+(col-.5)*rightZ+faceOffset*rightX
  };
}
