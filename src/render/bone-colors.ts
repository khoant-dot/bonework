import type { Bone } from '../core/model';
import { DEFAULT_BONE_COLOR, formatColor } from '../core/color';
const PALETTE=['#84c8ff','#f4b580','#a3dc8c','#d4a1ee','#f08eaa','#80d9d2'];
export function boneDisplayColor(bone:Bone,index:number):string {
  const c=bone.color,d=DEFAULT_BONE_COLOR;
  return c.r===d.r && c.g===d.g && c.b===d.b ? PALETTE[index%PALETTE.length] : `#${formatColor(c,false)}`;
}
