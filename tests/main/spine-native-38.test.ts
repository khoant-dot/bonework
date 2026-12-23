import { saveNativeSpine38Project } from '../../src/main/spine-save';
import { afterEach, expect, test } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { parseAtlas } from '../../src/io/atlas';
import { DEFAULT_EXPORT_SETTINGS, exportSkeleton } from '../../src/io/export';
import { encodePng } from '../../src/io/png';
import { readSpineJson } from '../../src/io/spine-json/read';
import { poseAt } from '../../src/core/animation';
import { renameAttachment } from '../../src/core/slot-management';
import {
  importNativeSpine38Project,
  parseSpine38Buffer,
  skeletonToSpine38Json,
  UnsupportedNativeSpineError,
} from '../../src/main/spine-native-38';
import { writeSpine38Buffer } from '../../src/main/spine-native-38-write';

// Synthetic 2-skeleton (alpha + beta) Spine 3.8.75 project created from heroDoc().
const SYNTHETIC_MULTI_SPINE_38_B64 =
  'tZVLU9NQFMfPCSkptOnDIo/SpgGUqcO0jFNn6LgQ6mNnBFTqwrhoJWqHtCmklR2DfI1u/Aaw8WP4IVywd+HGFZ5zQymlGfBFZu4/Jye3539vzv1N40f6kV7IF/NLXyS8CVGUQpgBCbFiNz98k3AI84scVnK1euW95R7KNCWMSZARdxznB80AGegKsAyzKMv7AEGWEX4cZQmxhFlUfhFhiWvY6XROJjg7yTLFkmSZRkxh1Wkcp0HDTBRhD049q87mT/IMXuFZ0v/cM5QK9+yGaZsLGPOKs3jFWbwNsUOYRcVPEQ1P6AJUeYkHFSkyhLKXC3g3BTEIIwuJUQ3pxych7xYmI54vQwB1mME5uNRyhaIwizp2wbEqBQcck2yo+RpWe4ZKFPEGKlzFa3Pd+XgsUTKBMmQxwuEYjtDCMEmx9BzjFOckXtAQovxgv9uG5ZVuG/jxQutViEAUYhDnh26N0neqcde3xMN7l5fgQxeg1ivkJtMRDOAwKjbSt0OQZHpLTQzw1rJBikZpqLR4dVzVIxTHaIzTmKAxCVOkyTWkDzQtNCU0LVQTmhGqC52BWfyKj+6bG66145pPnzxbLa+aj5237brVaLnmi62abbsmHV5r19nZMoW4zVrDKhRz9bbdqjVtK7dUeLVRdM1ao9luzeEtWsFtuzA/uAHI+uT24JTRqtU6RZSiAUKNayU05AeocQbo+rUA+vKvAD1PiyH4LPvT8voa8DQEnuv+hpu/i6chmt1PZwPLXTq3Md+FcxtdD05/sEqfr2aTS1zG5sE/sGmcY7PRx+Yb9d3/YDO/KKA67FK1Oz9o3aPKOE+V2LQMyh1uxtkl2kwb7M9GORvrz8U5l4Ax9P5PU5ieR9BoZPrn6Txvpj83yzlaM83GUC/9Cw==';

// Written by Spine 3.8.75 itself (command-line import of a JSON). Bone "sheared": x 11, y 12, rotation 13,
// scaleX 1.4, scaleY 0.6, shearX 15, shearY 26. Bone "plain" has a shear timeline (7, 8) -> (9, 10).
const SPINE_AUTHORED_SHEAR_38_B64 =
  'xZNPbtNAGMXfGzt2GjueuC00/+M0JSqbUCmLIhbEBg5Qsc4mlSKIlNZRCohVlWvQbHoDKiFuwAE4Aotmi1iwL/oMFlhtETtm8ZPnzei975sZ+xfBRdDvPeztfyTvQJMOW1DkbB4frhQN9h5MjkYvxifvTU3DZRUmOY/j74oGTADICSyBPVgAecGaTAsCR+AKirLgCfwml8vl1ZaoZUFFUBXUyDoP4+NVA022NHGKX5knL8ej+fhS0cjfHvskAArRHuBEIeBGBxL7od/3BpV3Z2lsNEtjo89prFN3ryXOpqPJ17/nRedAIQwBJ1wAbnj+r21m8ixN2Jpcpy25R/GbldLkBk2UuS6fm1yTo3mmNNVz+qixocTHIM3Hi7S4QZgWF36R4jJ3UIQHjRJ8maQe0TfAaN9oEZXEIrjVQm4/Bws28jBpIEeL9pQWQCjTgKmJnDRVzmuioImiJjxNlDRxVxNbmiijoonqAQnUEtYTNhI2E7YSBgnb2OYn9fTRUN7nePj2P4zh5Hj2+lWHO5q4N+10r/eM3Ru0UySnbcK+T/wxkodUhJdVtailrOaLtoFN/vxf62x0iWaXaGX3BbKvndW2Retwp0vQ+S3/AA==';

// Written by Spine 3.8.75 itself (command-line import of a JSON): the 66-vertex mesh "disc" of discSkeletonJson()
// with the deform keys of DISC_DEFORM_KEYS. Each key holds 132 values, which Spine stores in blocks of 128.
const SPINE_AUTHORED_DEFORM_BLOCKS_38_B64 =
  '7VhNbBvHFf4eSUk0RWlJmZZkWaIoSlYox6Zl05ZlRcvlTp1IMIzUFow0DYggVmzVjhX92XENORVUwwKKXHjJoYmBIICCHtVcguhm7eiSg40gJ/aQg4UgQQMJRdFWKtCLum85ROr1FCh8KRCEAN+A38689733vtndYfzT1KepXHYwe+ozon0wiOqpEwGiy1cmpufePjI+Of3m9b8HKEjZo9fevvSrKzf+GDKIotSGENHc9PQ/AhRECABq2NSyqbMWgTCbPfwzwqaeTZRNA19oZBNP0v3793dbGG1ls59NG5sDRO00Pj31bQeS1GkQFlBrEGXpQDRO94hXW3C/i0D+u4kJ6zczn+S/2lyy5jdG86sXtqx3ZCn/0eqYNbNczr9nzlrXlzrz15c6rTfLkbwoFa1iZie//4MPrYvzG+a2LFlnzVmT1xUAs1Tss07Kknnu4SMrs70+zNeTq2PD3eWIFd9c8saa5CrTzG/Lkjd+ndlhPC9LRW9cSdzhdfn35zfYT36x4jf/i4jJcfLZxB2OmzeKfczD3BhZYV7mcjnCPE3m/545a7Kvj9zYjK9e2PJ8f7W55MX8bmKCR66DN0YfPvK4tURMnm91lyO83upfLrM/a2hjlP1bLyZXOZ7182Ifx7d++cGHzMe6NLLC/Kyr2+vM15pK3GH+1o1cjvOxbl/Y4vy8Wn+d2fFGrg3PrUmuemN8c4lxrpc3ZrbXeR3Xk/1wfdkv15vjcP05LveDeXB/mBf3i3ly/5g395Pz4P5yXp7vlojpxYw+fNRwlNYIACEAIIAggIosQ54uazxh1qKO1YkwgLCnzT2eOCOeOus9eUbRwBpFI4BGGAAMxADEEAcQRxOAJuwFsBcJAAnsA7APzQCawVJu8bTc6ol5v6fmNhxgSaMdQDs6AHQgCSCJTgCdSAFIoQtAF9IA0ugG0I0eAD04COAgegH04jkAzyEDIIM+AH04BOAQngfwPA4DOIwjAI4gCyCLowCOoh9AP44BOIbjAI4jByCHEwBO4CSAkxgAMIBTAE5hEMAgTgM4jSEAQ3gBwAsYBjAME4CJPCuwsgdRAFCA3Ui/jYkvgDgbzjmNut8FwjG6R7hLCARCodracDgSiUYbG2OxpqZEorm5tbWtrb09mUyl0ument7eTObQocOHs9n+/uPHT5wYGBgcHBoaHs7nCwUhzpx56aXR0bNnz517+eXz58fGLl585ZVXX33ttWLx9dffeGN8/PLliYmrV996a3JyampmZm7u5s1bt27fnp9/992FhUVapLtUuR+xaurZNPG9RIxW9o8YSdwp/B4QZyYm7JZin7A2Ru1LM5+I0ysJ+/3lsjgmS/bnIysiY87afzJnRUcuZ/9zZEXEZElEABHYXhctmR37z4BIby7ZXwDiSC5n/yGzI05uLtl3Hz4SJmAPL5eFKPYVvilHxIvb64XWC1tiRJbWqqPCHTXPUesc5cdRfh0VR6q4UvGQipdUPKXiLVUeUuUlVZ5S5S1VHfj3Gv92rzt83Z3v8Hx3vcPrXX/O5xX/Dvt34zkcz40vOb7LR7p1YH4yXeErma/LXzJ/Nx/J+bj5SbcOnK9068D5Szf/QnVUuK3m2WqdrfzYyq+t4ggVVygeQvESiqdQvIXKQ6i8hMpTqLx5byPB8tjHpn2EQsgaxE+9cMAgMUABxMl7BFGcAlX5+GFVVT+siu6HVU/8sGqZH1Yd9cOq4X5Y6cEPK7n4YaUmH1wVtR9WWvTDSqp+WCnZDyuh++Dq/vDDapv44LX/AuudOPqQjp6go0/H0Sfv6Esl9YWV+jZIfdOkvsVSLwipl4/Ui03qpSn1QpZ62VdvHhrfjsa32oIa3o6Gt9rAmpo4mpqo7a+pt9TUW908NL2UaW3npabz6s6kUZXUqErd1zSKlU8rtnp31OwGHax3YutD2nqCtj4dW5+8rS+V0BdW6Nsg9E0T+hYLvSCEXj5CLzahl2b1aRCME7+nJWl3d3cX1MDHnsvXbnwTCAcpVEFrKkMdURh7skYkyW+iu/WVIYoFVFaEUEMpdFE36gyiJqpjV7++dOvbgEG0l0L4nogfMJSgPdgiolzAoNAYxfnHX4hfbBEkCvG7eeWsxW/TlbMW8NRZq8F7fY1dp3sUmHqwBjxw35UfVM8K6uxkMf7TtR/9taD/Ih9m8IO27BQQ/NszaQshnuUdAQruqPH98TP7DuJ//BQ+dsOvAYXH+OnzY/r4tfTXZ9dpxVfwMYVQkzVqvf8BQhREDdVS3STVev8ehIIIGYQavkN/T2GDEDEIDQZRw2NqNAgxg9BsEFoM4jO+QWg7TwQc8Gy7Zzs8m/Rsp2dTnu1Cmr4M/GyoODM3PX6lePv/+ylem5p552Y39RiEg5P/ot6na4CMBluA14YQ6vroP1vl/eHXgMYnUYPR2JNYnLG9SFDlj8d26uglJHsJnU/OS/G8riexNGPd1NNLoPof4H8D';

const DISC_DEFORM_KEYS = [
  { vertices: Array.from({ length: 132 }, (_, i) => ((i % 7) - 3) * 0.5) },
  { time: 10 / 30, offset: 128, vertices: [1, 2, 3, 4] },
  { time: 20 / 30, offset: 10, vertices: [5, 6, 7] },
  { time: 1 },
];

function discSkeletonJson(): string {
  const count = 66;
  const round = (value: number) => Math.round(value * 100) / 100;
  const vertices: number[] = [], uvs: number[] = [], triangles: number[] = [];
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * i / count;
    vertices.push(round(50 * Math.cos(angle)), round(50 * Math.sin(angle)));
    uvs.push(round(0.5 + 0.5 * Math.cos(angle)), round(0.5 - 0.5 * Math.sin(angle)));
  }
  for (let i = 1; i < count - 1; i++) triangles.push(0, i, i + 1);
  return JSON.stringify({
    skeleton: { spine: '3.8.75' }, bones: [{ name: 'root' }], slots: [{ name: 'disc', bone: 'root', attachment: 'disc' }],
    skins: [{ name: 'default', attachments: { disc: { disc: { type: 'mesh', uvs, triangles, vertices, hull: count, width: 100, height: 100 } } } }],
    animations: { wave: { deform: { default: { disc: { disc: DISC_DEFORM_KEYS } } } } },
  });
}

type DeformJson = { animations: Record<string, { deform: Record<string, Record<string, Record<string, unknown>>> }> };

// Written by Spine 3.8.75 itself (command-line import of DRAW_ORDER_JSON).
const SPINE_AUTHORED_DRAW_ORDER_38_B64 =
  'xZTLbtNAGIXPGY8vuTgTNy1t0sRxL7hl0bBACMSCgngBxDqbhKSlUqijlApWUdXXyEO0G96C1+geIfZGv9NAU4pE2DCLbzzH8885mvE4uIwuo0etp60nn8kVGLLAJhTZG3U+7iWjXv+bosXWw6P3ncP+yYU2ZJE1aHKUJN8VLWgAsAWOwN0/AzxBToZ5QUFQFPjyoiQIQk4mk3RV1DVBVVATrJN1dpPjqwZCNg0xhmMI15BLdMX75N3pwcHgShmyQo0yIY/LzKFC7ipD6w0DVLiiZD2L1M/PZiH3X8xCyvBWSB8lGEPuUIG+WJ13lGdRh0zTNLWnnUt6yCEfEkBamHZFjEFdRiDrzOxfDgGruqC7uuHevcM9+oO5c6Ouv0Cdezv0138IjetF5IOw4cCFBw0LNh26AzoAobQFbQhbTrLsGSJvCN/Q9ut+7F9Hf/v30WclvQVK9koS1hD3DLFqiDVUDVF7TQLrGesZGxnDjM2MUcYNbPKLevWsPRwl3X77039s7aPj4emHLW4b4v7gcfz7PmP3Dm2M7Iw13AeyLz9bdm19lOZVI2p5XgtEq2CZ039HnY2YCGOiOT8vknkb89qmaFvcjgkWfsk/AA==';

const DRAW_ORDER_KEYS = [
  { offsets: [{ slot: 'a', offset: 2 }] },
  { time: 0.5, offsets: [{ slot: 'b', offset: 3 }, { slot: 'e', offset: -4 }] },
  { time: 1 },
];

const DRAW_ORDER_JSON = JSON.stringify({
  skeleton: { spine: '3.8.75' }, bones: [{ name: 'root' }],
  slots: ['a', 'b', 'c', 'd', 'e'].map(name => ({ name, bone: 'root' })),
  animations: { shuffle: { drawOrder: DRAW_ORDER_KEYS } },
});

type DrawOrderJson = { animations: Record<string, { drawOrder: unknown[] }> };

// Written by Spine 3.8.75 itself: 41 bones, the skins of SELECTED_SKIN_SKINS, and skin "red" selected in the
// Skins view. The skeleton points at the selected skin with a reference that takes two bytes in a project this size.
const SPINE_AUTHORED_SELECTED_SKIN_38_B64 =
  'vZi7b9NQFMbPlziJm8R58OgjTZ1HIaIEgmgRIAZQGRgYEOrAwIDU0CAKVSMF1AGJCBgYGBgYGIjEwMBKAxSokCrxv8CKGLowlfPZiCpqhcTAsXQ/Xx/b53evh9/g/Gp5tTzTON04tQbslyyQQkkiwPz1u4srraN3bi9+jyCKh04WU2kUxAE67fam1sQRPWKMOCNx7oGIyxjiZZKRYqQZHm9kGHkfvV5va4TVUcYYo8AYB4potpe/TYiPUhbSld/MZl+JrsP3dyXOlpXI2b8SU8X0TthbhWWsYO8UtscK9l5hw1awNYUVrGAfFOZbwT4qrGoF+6SwmhVsXWGHrWDHV5XWMKPRIdNmNErkpBmNFjljRqNGzprR6JHzZjSK5IIZjSa5aEajSi6Z0eiSOSvaNF1yxYxGl1w1o9El18xodEnTjEaX3DCj0SW3zGh0ybIZjS7pmNHokhUzGl1yz4o2Q5d0zWh0ySOY4SiTx3Y42uSJHY46eWqHo0+e2eEolOd2OBrlhR2OSnlph6NTXpnhTlAqr/87Lp5FtI5c2JwRNmeEv2SISTO8eMbHlh4CL1hhe+FnxI3CCaux8JQA3PobDOlI+tAGW6nwlFZY+JIjMZSlgkk5Ave+SB/AzfnN7fLf18PNMrbXwwad1sIxNlmHdoEb/HhqfY1kgfpnOIgtQVtCIk5UHN14TG9UN6C7l0TwHcjlzA1vJHXq6dTrI6PTnI5hHSM6RmVMs3AZuq3xIItBTgTpB1kKshxkZQPV+CQO6EsHd65CaktfcGiXelcisz9EHElM8fv9OYLv4UlmsJplNTdYy7O2V/Yh/GFXxEQN4usoDT5X5nOVwVqVNV20Po3UdvkX';

const SELECTED_SKIN_SKINS = [
  { name: 'default', attachments: { body: { body: { width: 10, height: 10 } } } },
  { name: 'red', attachments: { body: { hat: { name: 'red/hat', width: 8, height: 8 } } } },
];

// The four projects below were written by Spine 3.8.75 itself (command-line import of the JSON next to each).
// Every constraint differs from the defaults in one setting, so each setting is pinned to the field Spine keeps it in.
const SPINE_AUTHORED_IK_38_B64 =
  'xZZNTxNhFIXPmZl+D31bQD5KaUvBRkmoiSZaDbEFYiRxgWHDhsTQWkgD7ZC2GFeE+CPc8CNEEtcmujH+DkncaEhkYdygd6BQbJtWSuIsTmbuvPc89953ZjLBvdhe7E4ylbz3jrwGRfoYhUYW1qc2y1b2QKPO5K1CcWUtX3ljKJomQzDIsmUdadRhAIBDxCniSu8AbhGPXHpFfCKmSI/c8IsEI9zd3T0elOiQyLBISGSEDDNrlQ5GEWFUEds4Za681ai7WxNn5y9J9IXNRti+Rt3fBiZyFbBsu85itc5mP3UNq7aB2Rs3ewj4ZmLNYMdp/ANsvwPYjMDmuofl2nQmnJMxfuh+jM87hn2c7xqW7xz2unuY7NlkG5i9Z1fw6K923ln3e7bWOezX5WFORbgU2UuXQIvWiwNNkX00MM2QnPbTgzR5X1PUFhlEmjOa+Oik8XCnVlw6c1YcAM/7HcArlz6RHvihEEAwkwFqHlK//qi5ReaPhZydfyHPLGw0DDjgTDEgRZl+s1cPGZpDrOwpueGBFz6YdhoAJSL9FdanioWfA9I03DCow0EnXRt0AoRm6DAU4ZCBTLsVGaes4quKpgiDjiYL4wu1GZ7UQ/OuXU26o2oq64XvA7bLNryK6FGEXxEBRVfqca3DSTOpR1p6Zg7/8rRWj6TFWj0DesRgh/Vk86Uv9bnxpr2waW7OKm6W85Uf9fmJhny2nkW1nK/mvtan326Zzob0rVJh1Sp/s9OXRAcVMYThk0k+S+VSa6n1lJVaCj0lgRFbw7aO2hqxNWprzNaxhTg/a3MPluX/Ir/88r8dy4XS5lZ1nBOKuL7xJLGxeKPxUcQ27LfKgOsmUXe4T1/Ci1El0cDFWFBifejnyX9WmKMJIpIgohfXxWTd2MVYXGLjnEgQ9J2HfwM=';

const IK_SETTINGS = {
  'ik-mix': { bones: ['a1', 'a2'], target: 't1', mix: 0.25 },
  'ik-soft': { bones: ['e1', 'e2'], target: 't2', softness: 7.5 },
  'ik-bend': { bones: ['b1'], target: 't2', bendPositive: false },
  'ik-compress': { bones: ['c1'], target: 't1', compress: true },
  'ik-stretch': { bones: ['d1'], target: 't1', stretch: true },
  'ik-uniform': { bones: ['f1'], target: 't1', stretch: true, uniform: true },
  'ik-skin': { bones: ['g1'], target: 't1', skin: true },
};

const IK_JSON = JSON.stringify({
  skeleton: { spine: '3.8.75' },
  bones: [
    { name: 'root' }, { name: 'a1', parent: 'root', length: 50 }, { name: 'a2', parent: 'a1', length: 50, x: 50 },
    { name: 'b1', parent: 'root', length: 40, y: 100 }, { name: 't1', parent: 'root', x: 120, y: 10 },
    { name: 't2', parent: 'root', x: 30, y: 160 }, { name: 'c1', parent: 'root', length: 30, y: -100 },
    { name: 'd1', parent: 'root', length: 30, y: -200 }, { name: 'e1', parent: 'root', length: 30, y: -300 },
    { name: 'e2', parent: 'e1', length: 30, x: 30 }, { name: 'f1', parent: 'root', length: 30, y: -400 },
    { name: 'g1', parent: 'root', length: 30, y: -500 },
  ],
  ik: Object.entries(IK_SETTINGS).map(([name, settings], order) => ({ name, order, ...settings })),
  skins: [{ name: 'default' }, { name: 's', ik: ['ik-skin'] }],
});

// Constraint "reach" with the keys of IK_KEYS.
const SPINE_AUTHORED_IK_KEYS_38_B64 =
  'xZRPTxNBGMafZ3babrvbThewQNl2W/40mGg9eLB6oAUvHo3nXoppSMOfbRCNXki/BvZDiCZ+CD8IiUcSvWPeASIbSmqMiXP4ZebZed/nnXcnE5zWTmuPm63mk6/kPRjSYwRFDnYf7vY//FB02Hw02O/t9N980obaZxmaPIzjn4oONACkBGlBpj0CXEFWljmBJ/AFeflQEARVjsfji3lRFwSLgrJgiQy5HR+cVVBlZIhjXHn2Pis67t2OWy/+0tEL/dtmXxSdwhQzwb8wO5pyMtvLrXPA26xNMrto4w/M0obIGHKGGTHdj9+dKUPOUiNkSaZzzCIinypD5xUDRKwryeOQemN0XVy7kyhOcNl2meVRgEERgSjXOTaHgLM2JYXANnNyivM7U2ycnHy8UUUiRWcEyC1NId1iURkqv+DPOCWtUhJhG+0iixw8+BLWAWBEtbe833v9vSRtgwtNBymmmdljGiCUdqANkZKWhq4hcobIG6JgiKIhW+sSO2+IBSzadfklCSxZhpYVy6plZFmzrGOZ39TzZ93hYbzd777/X6M7OBi+PVrhqiHW9h40bh8e6xO0Y9g/ppG5T9wY7tUdSapG1GJSC0SbxRwvX6eQlQZRbRBRcl9N9tWT2rJoK1xtEPR+y78A';

const IK_KEYS = [{ compress: true }, { time: 0.5, stretch: true }, { time: 1, softness: 4, mix: 0.3 }];

const IK_KEYS_JSON = JSON.stringify({
  skeleton: { spine: '3.8.75' },
  bones: [
    { name: 'root' }, { name: 'a1', parent: 'root', length: 50 }, { name: 'a2', parent: 'a1', length: 50, x: 50 },
    { name: 't1', parent: 'root', x: 120, y: 10 },
  ],
  ik: [{ name: 'reach', bones: ['a1', 'a2'], target: 't1', softness: 2 }],
  animations: { move: { ik: { reach: IK_KEYS } } },
});

const SPINE_AUTHORED_TRANSFORM_38_B64 =
  'xZbPThNRFMbPN53+/3NpKYWW0paCjZhQTUqCmjB1YAExJhBXLrpwwBYaB4a0lbgijWtfoLDxDSRR38FFWfgQdWWMUfeaM20pDRWGWOMsvtw59+b87j1z7pcJnqROUrns3eziB2CMBOBFkiSgVtH2qiWjsju/XzE2WxJsyN4u72rbxepbWcDjQ4xkoGIYPyXYSCYisrM4WJz5OpGLxc2vHhYvi4/FzxMBlmACx8fHv8Y5OsESZYmxTAJxbBp7rSlKIClAh9Rh1rTKdpGpriuoyx+JvMtrRD71jVWqN+67ANycrxg1rda6HMkMD8t1DzoYaX4A3SL127Co1S1Nt0JcTg2NuFPUvlshrg2LaJRK1WLthxXm/rCYurGlfbFCfD0sYqWoa7XygaWPObSmrT4vf7UCfP+XQIcAOQUQgpPBu8ZBSxLAKGRaQICHYbhpEViRBKTHCNIi7kmcxwbISr27ufyDs80RkTsfbRx58rlczpt/1Dz1U4AEjVCQl3Zz8FWzLQ1MoUQbR26e8Cjvcjmv8rlU6kvBLmknBzlVRGwBOV/vKxGLa6nZPG17F8+2S8QjP48CLJyNqJ0wxDIqAF8oTGNkemPHqiIC5CIZNrLDAacOBxFIkm0kC5CdS7fgEkAavAqvqpIAybAPWJhe7Vb7z/vuee719p3t7ZtbJ2LiDskjQH4BCgjQiABFBFxqvo1XHjVPh4WP9PBndsuVs3JQpdE4sk6KnTsoW6xVSu88SpM78nJK4hyFbXUQReV+VTeurJp6x6QoojAX5M4OqfUOJd2jdKz0+qexUrNMGF2OaZ//hnIrTGPoXJ2OZZqg9XEBmqBou/WeqAX1qfpM3VF1dT22ARBNmho3dcrUhKlJU1OmTq+m8UlauV/gn6hi4eX/fgrlvf0XtRnMCtANfSWjP7x58cbTIZk2J5NzDnTucbXrGeiPCo6O9MeCHBulMNq/lnFMZUCJDCjZvy7F66b7Y2mOzWA2A4K3F/4N';

const TRANSFORM_SETTINGS = {
  't-rotate': { rotateMix: 0.1 },
  't-translate': { translateMix: 0.2 },
  't-scale': { scaleMix: 0.3 },
  't-shear': { shearMix: 0.4 },
  't-offsets': { rotation: 11, x: 12, y: 13, scaleX: 0.14, scaleY: 0.15, shearY: 16 },
  't-local': { local: true },
  't-relative': { relative: true },
  't-skin': { skin: true },
};

const TRANSFORM_KEYS = [
  { rotateMix: 0.5, translateMix: 0.6, scaleMix: 0.7, shearMix: 0.8 },
  { time: 1, rotateMix: 0.15, translateMix: 0.25, scaleMix: 0.35, shearMix: 0.45 },
];

const TRANSFORM_JSON = JSON.stringify({
  skeleton: { spine: '3.8.75' },
  bones: [
    { name: 'root' }, { name: 'target', parent: 'root', x: 100, y: 50, rotation: 20 },
    ...Object.keys(TRANSFORM_SETTINGS).map((name, i) => ({ name: name.replace('t-', 'b-'), parent: 'root', length: 20, x: (i + 2) * 10 })),
  ],
  transform: Object.entries(TRANSFORM_SETTINGS).map(([name, settings], order) => (
    { name, order, bones: [name.replace('t-', 'b-')], target: 'target', ...settings })),
  skins: [{ name: 'default' }, { name: 's', transform: ['t-skin'] }],
  animations: { move: { transform: { 't-rotate': TRANSFORM_KEYS } } },
});

// Also holds the bone "sb", which belongs to skin "s".
const SPINE_AUTHORED_PATH_38_B64 =
  'xVZLbxtlFD1nZuwZx4/Pdh5NUseeJE1UFg6LiIeQyJNIA3RRIRYssrFTJ7XqV+M0qoRkKiQ2CIkNmzSb/gO6gB/Arov0H7BAiOwQQqJ7w51H/UjkOg+JkeaM5874nPvd1zep5/Zze3np/aX3fibHocgoc9DIRuHgfr6xXy+eatS59Ha5WtgrNX80FCMxTsMg9+v1Vxp1GAAQEggLmKtPAEsgIrcjAlGBmEBcHiQEUlkeHx+3b4h1UmBKYFrgJplhsV47nUGWOUW04Gs2f9eoW29QXHt2ccVoJuaLcY6WSH3d1BRhMFRhGCA0Q4ehiJC8kg4rMpYwFekwrcmN52Ax33xQ/muwk+vPgJGNKzmJFnTG3SwUyn9qlk4jy3a73Q55F5O0ENniRAxxKuobL4BNBzAnrSQ1zfICJXpRgXSKsV9s9Bzrtndu/OSfL/zzV+86Ki+Nyb/HBTLv0MDWAiUUlqYYfpcaUqQ8Y4paQN9nDtT6zIF4nznwpd/su9Zv9j3VU8wi919gvkIbthcyAyHamOU8RrIE0I56lxha3QUtVKb86i9oemkTSFAWnaQm6Wi4+Z9wa6TVqdtivlFvVuv3ToeojPWrVkanFBuFnXJtL79bflz6Yxjlv69buVHa3ynVXg3TD/Z1ae/XD/I79wvDdaFz3aq15k6hMkyaNxrXJX1YqDwq/TOM5HdXlczI3NtakLmXpiny1frhqcy/URooUjpfH2MEJfITTVH7jCmUuOf2uU4aK09et9Za4OCHJycv+/aKOBJQSCIlNwGHlKf+4FyK1d3d3UEUskuFEIYJK5jX27ptrBwdPfWplpeX/UafOnrq7yO/uY0u24nX6Jvqo+SW1+VezCcU4a/2485qH3qrPd/TNZzZGM9Z7MNBi11/A0X3Yqu+e5923Dsc5N7KnZOXEQnLQPcOB7m3IulcHdI9gzpCDNM8Z5dNFy13jo4oIq7IuJ1QRFIREvcbimaQS0e3Lzq0JZekl0x/NgtrwHjn4ozUOuXRM3m7ee9eglc/y+vP1W7mzy8TA2oB8+up2c35xaU49X5Obya6xFVnehJTkrpv6HxL53s6P9A5ojyYvksCN13MuDjjYtbFnIu2i7OY44m2+cG2fKCWth//j8d2udZ4dDDPW4pYqHy5WBm/fbaU0YLbMQbMt9j9keVGMo5Er1WJNdlrS4ltFGP0PtYznFkksotErvc9W96b7bXNiW2etxYJRjvmfwE=';

const PATH_SETTINGS = {
  'p-posmode': { positionMode: 'fixed' },
  'p-spacing-fixed': { spacingMode: 'fixed' },
  'p-spacing-percent': { spacingMode: 'percent' },
  'p-rot-chain': { rotateMode: 'chain' },
  'p-rot-chainscale': { rotateMode: 'chainScale' },
  'p-values': { rotation: 7, position: 0.3, spacing: 5, rotateMix: 0.6, translateMix: 0.7 },
  'p-skin': { skin: true },
};

const PATH_KEYS = {
  position: [{ position: 0.1 }, { time: 1, position: 0.9 }],
  spacing: [{ spacing: 2 }, { time: 1, spacing: 8 }],
  mix: [{ rotateMix: 0.2, translateMix: 0.3 }, { time: 1, rotateMix: 0.4, translateMix: 0.5 }],
};

const PATH_JSON = JSON.stringify({
  skeleton: { spine: '3.8.75' },
  bones: [
    { name: 'root' }, { name: 'sb', parent: 'root', x: 5, skin: true },
    ...Object.keys(PATH_SETTINGS).map((name, i) => ({ name: name.replace('p-', 'b-'), parent: 'root', length: 20, x: (i + 2) * 10 })),
  ],
  slots: [{ name: 'rail', bone: 'root', attachment: 'rail' }],
  path: Object.entries(PATH_SETTINGS).map(([name, settings], order) => (
    { name, order, bones: [name.replace('p-', 'b-')], target: 'rail', ...settings })),
  skins: [
    { name: 'default', attachments: { rail: { rail: { type: 'path', lengths: [100, 200], vertexCount: 6, vertices: [-10, 0, 0, 0, 10, 10, 90, 90, 100, 100, 110, 100] } } } },
    { name: 's', bones: ['sb'], path: ['p-skin'] },
  ],
  animations: { move: { path: { 'p-values': PATH_KEYS } } },
});

// The transform project above after Spine 3.8.75 imported it into a new project (Import Project). That import
// drops the constraints from the skins, but Spine still exports "t-skin" as bound to skins.
const SPINE_REIMPORTED_TRANSFORM_38_B64 =
  'tZbNThNRFMfvaadfM/2gpRSopS1ViZhATEqCLpg6sIAYF8SwcMHCgq0QB4ZMG5cGXfMCwIZHIBHfwQU8Bq6MIepez//OQNtQxxLLJPefO+fcnt895945afK4eFwsTz+env1MNCQSRBoVhI+oaVe3G3XL3prasa21cx/56YOSIDVKWaEQ2Zb1i21CEfwEIEFIqLIrRBgSwasK0SBRSAyOOCSZp8PDw9/DsI5ARiFZyB2iHK1Z2+djIk+FBIn3wmU2q/abGqhhZf4LU+eXmGocXafCq8Ebhbc3qpaLXgOuTdlWs9o8l0iE6pooHCrkpol2R8rCm1fUC0/qRb+ojfWq6RDni15EePtE3KhVfzjEJU/iUr+IVr3eqDV/OswdT+ZOv5imtV795hD3PIl7/SLaNb48m+/cwzzyhB717TDfbn53gCeewJP/BAZZQ9ykUhQCeMviPPl1kBQxQ3FM0xQRs0QLPPe9oCTPn/gQx0+k6LuXm6s8vdocv0Yqo/sHaqVcLmuV56dnMREXCTEgklh6GQOfmn+uawidfx2BQ9U/cQj9a73eEQJdMsAFCRmU8ccV/CYAcUoECc+dnp5FICocGiQKcUqEJYjGjwyYggxystFUWgwJ2RvdVpXhAoXZ4BcBClLIJIaQ8Cm8B/YEULqZMGuJsIo+NrhOPAl0WVhadKvNdVdZYzziPAZ4MCZsVJx8dC5ZANKWjzxyyA3zybTyueqDSOnvlWuR9P39Aw3SEynbIsne1yullY/OxxWDeFDybRT0u24UAxfJWP5n1YxHkqInVieTuHIpY9ellFoUt8fdPJteajaRpkuO7Gu3Q3nI2ZB7p91edjug6bbD4f6VkXd+mFEjYtS53yvGS2PVeGW8NjYMM7tMxP1Iak7qmNS81ILUotTxxVLwLt3jSPfNhQnz2YPrXxd/U7KlKCI0SaLtkdlw++i0JmAd6LQlYRsUaXL+vuVobIJEnkehc10R68Y7bSXYeIu8mrSW+Q8=';

// Written by Spine 3.8.75 itself from WEIGHTS_JSON: a mesh bound to the bones A, B and C. Spine bound them in
// that order, so it lists vertex 1 as (A, B) and moved the deform values of that vertex along with the bones.
const SPINE_AUTHORED_WEIGHTS_38_B64 =
  'xZVPTxNBGMafZ3a6u9Btp8t/2tKWPzYatRhI1EjEXTGRI/HMQTAEiUgJoHgwpHry6J0L30AuXjz5AUz8Cl5IPBrjvfLutoFSiBBNnMNvdp95Z953n5nd9fdL+6XJyu3KrY9kLwyZZBGK3F5aWX66tXl9faO6eKBosTK+8nxheWnzgzbUHrPQ5Ea1+kvRggaAhMAWOPdqgCvokNtOQVLgCVIykBb4Be7u7tb7RR0QDAqyghyZ52J17WAIBRYNsYNGzrehouX+IWNYunjGZN5rT3b/PMn2/lGymfMk+/GXyWxDVpjzfLpoNJnf7I9fp8ZpQ8GKBEKl+SYjzvqCLHIYgZNxM3RhQymt7bhEmZoUdB3LcVbrFvRIdK8g/5AalRwNLS/tdXl9ylDfpIJPq1laVI1PO9gDgs/tSzbDA2C6dhQeZgApPPgGhO3h8UNfu/tp/+drCW8OhzeAMADCOSB8fCIcmLj6ZbslfP1w9RoQvgPC94DlU6wvsF6v18GUbPST1erWd+Va1LGciDuHdNFRyXUWCKCejDsPO2hM0UiwhGGOwjFkFx1ZbHvh5YEyZDc1pujKZQ87ME1OKkP1iD6mGSipzSK1OBKfLvEnPl1ye+JNTSENg8wzDjA6XsEpW9f0PwgOx2unjDeMbhp/lqO+iM065XxbDy5eZryKNaGRqORsOHChaSFBm86qbA+htAVtiISYN+UaotMQKUOmJtKGyBiizxD9hhjAoCGycySQi5iPOBSxELEYsRRxGCP8qmbuzMv3cmn+1f9t8ytr6y+2RjlmiEurs+V2A3D5FG0Hkf0azhUe38jo85NCulU1omZaNV+0bvQw/qXkOVQmCmWi2BpXkrjhVm1EtFGOlQkmj+Tf';

// Per vertex: the number of bones, then bone index, x, y and weight for each. Vertex 1 names B before A,
// vertex 2 has a negative weight and vertex 3 one that is almost zero; Spine keeps both influences.
const WEIGHTS_VERTICES = [
  1, 1, 5, 6, 1,
  2, 2, 7, 8, 0.25, 1, 9, 10, 0.75,
  2, 2, 11, 12, 1.00135, 3, 13, 14, -0.00135,
  2, 2, 15, 16, 1, 3, 17, 18, 0.00000001,
];
// One x, y pair per bone of each vertex, in the order the vertices name their bones.
const WEIGHTS_DEFORM = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const WEIGHTS_JSON = JSON.stringify({
  skeleton: { spine: '3.8.75' },
  bones: [{ name: 'root' }, { name: 'A', parent: 'root', x: 10 }, { name: 'B', parent: 'root', x: 20 }, { name: 'C', parent: 'root', x: 30 }],
  slots: [{ name: 'cloth', bone: 'root', attachment: 'cloth' }],
  skins: [{ name: 'default', attachments: { cloth: { cloth: {
    type: 'mesh', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], vertices: WEIGHTS_VERTICES, hull: 4, width: 10, height: 10,
  } } } }],
  animations: { wave: { deform: { default: { cloth: { cloth: [{ vertices: WEIGHTS_DEFORM }, { time: 1 }] } } } } },
});

/** The weighted vertices of the mesh "cloth" and its first deform key, with the 5 decimals Spine exports. */
function clothOf(json: RigJson) {
  const round = (values: number[]) => values.map(value => Math.round(value * 100000) / 100000);
  const mesh = (json.skins.find(skin => skin.name === 'default')!.attachments as Record<string, Record<string, { vertices: number[] }>>).cloth.cloth;
  const key = (json.animations.wave.deform as unknown as Record<string, Record<string, Record<string, { vertices: number[] }[]>>>).default.cloth.cloth[0];
  return { vertices: round(mesh.vertices), deform: round(key.vertices) };
}

// Written by Spine 3.8.75 itself from NAMES_JSON: attachments of every type whose name and image path differ
// from the key they have in their skin.
const SPINE_AUTHORED_NAMES_38_B64 =
  'xVdLbxtVFD7fzNiexJ7cGZK2iZ3YzhOQ7fGC8FA2pEIRGyJRtUJdZIFNrcbFE1uxK4EQoSBBf0QkZFAEgg3dIFZI+QPd9Dc0UlalRd2wMpx7PbHHHlekhGak+e7Mufe8zz13xrmXvZd9zX3LffNX4AIJII4MacBOyas0C43devlIgw63WPVKNyvNXwwBJJAkA9it159q0MkgIoowRBlib98hMhnG+HWcIc6QYLB4YoLBSWN/f79zianTDDMMSYYUMItyfedojtLICNAeRQVm8jA/J4LFypuFemu78qdm6jDS6HQ6nYgaYoBJYzSeBhF14mpI0B4B5XLh48pfBkWQpXkskpJnAx/Vqo3gVA62coZBOcOgnLmcJUowWKh6N4s3Co1S63hCqe+ap2gh1k2ZNJZLhlknWbafy4ovh5TXStVHo7QvjdDOPD3dLlIJByZ1L9brj/3PVhFsIkgjjXSiCRUST/pvs3kOQ5JStEAx27RhUpQ0zTCiqjxYSJzhpT5tzOKP/c+T/DDFqy8wzL4Lg1wXXJOmJmC8AY0cgOfgQPPFDZB9iSFkvkOEMFl3QGnKDETaqzRHpdl1QwPthRWhX9TPEKcWbgJNr1Cut457IsLU1LwRtd6oV3dawblVTMYSpg2ZFzKG8xIdlZfBfLwOg1avn+RDP5N86A5k3D/8gzrswW7lRrFcLvzToY4MEUEWpuxGlYeaQPw0G7cp4xjcO81Cs1Z/+swUNHjVwG4JSwHbKVVsS1N7vMHsRZC9dYrNvuzb2/A1cKt+2CdevZ+B/NtG65TMXYv6+6GKVql17Fv4NYZte95ms/xiOsxdnEeL2ewm2OvPsNr/I1L8n3p2bahnS3HfwSp+D7Wk23leTNAPzjnoJxv3ih/eFJSvP2DIxx8R6kMbED9BEz9Dd37DkJaap7rYeycJPMDq9auIR1lEbJ33GosdS+PJk17zUy1ccn7gc17DVMI+wy5+7RD/UxtfW7t/4on88JKOTPuObOBigiwI6JKxTRSbNm1omjnsUeKwTYFrvd0bfb3yboz2dONBz9PogO2+/H8XgPX2SHJI/Y0oS99UP1ydL/oSX2ptF3qHCZ/mTAkc5n4cDURqnHKQZuhkCFBEAAu3ogIUk5/UsmwO4bax8QBXf0fOy33mHsC9i/yn+b3cV8h/g9wd5Fv5K/lvkX8EZjOlkHEBsgSi1svWnLVhNaxNy54QIFuALgrQJQGaphkBSr4PEKUkzkqck5iWmJGYlThPC7ivvbO2xT8dla1PzvPaqu40brcWsSRAy8NhpJXaY7wSQt8j7fJjIoNir6K/LuWJadFEkCqYagdpDtMmaQrqp2wWcyug9AooE1yX5XXzQdoC0xaxtAJCvEf+Gw==';

const NAMES_QUAD = { uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], vertices: [0, 0, 10, 0, 10, 10, 0, 10], hull: 4, width: 10, height: 10 };
const NAMES_JSON = JSON.stringify({
  skeleton: { spine: '3.8.75' },
  bones: [{ name: 'root' }],
  slots: [
    { name: 'd-plain', bone: 'root', attachment: 'd-plain' }, { name: 'd-path', bone: 'root', attachment: 'd-pathkey' },
    { name: 'd-mesh', bone: 'root', attachment: 'dm-key' }, { name: 's-slot', bone: 'root', attachment: 's-plain' },
    { name: 's-mesh', bone: 'root', attachment: 'sm-both' }, { name: 's-other', bone: 'root' },
  ],
  skins: [
    { name: 'default', attachments: {
      'd-plain': { 'd-plain': { width: 10, height: 10 } },
      'd-path': { 'd-pathkey': { path: 'img/d-path', width: 10, height: 10 } },
      'd-mesh': { 'dm-key': { type: 'mesh', path: 'img/dm-path', ...NAMES_QUAD } },
    } },
    { name: 'red', attachments: {
      's-slot': {
        's-plain': { width: 10, height: 10 },
        's-named': { name: 'red/s-named', width: 10, height: 10 },
        's-path': { path: 'red/s-path', width: 10, height: 10 },
        's-both': { name: 'red/s-bothname', path: 'img/s-both', width: 10, height: 10 },
      },
      's-mesh': {
        'sm-named': { type: 'mesh', name: 'red/sm-named', ...NAMES_QUAD },
        'sm-both': { type: 'mesh', name: 'red/sm-bothname', path: 'img/sm-both', ...NAMES_QUAD },
        'lm-key': { type: 'linkedmesh', name: 'red/lm-name', path: 'img/lm-path', parent: 'sm-both', skin: 'red', width: 10, height: 10 },
      },
      's-other': {
        'bb-key': { type: 'boundingbox', name: 'red/bb-name', vertexCount: 3, vertices: [0, 0, 10, 0, 10, 10] },
        'clip-key': { type: 'clipping', name: 'red/clip-name', end: 's-other', vertexCount: 3, vertices: [0, 0, 10, 0, 10, 10] },
        'path-key': { type: 'path', name: 'red/path-name', lengths: [10, 20], vertexCount: 6, vertices: [-5, 0, 0, 0, 5, 0, 5, 10, 10, 10, 15, 10] },
        'point-key': { type: 'point', name: 'red/point-name', x: 1, y: 2 },
      },
    } },
  ],
  animations: {},
});

// The name and image path Spine 3.8.75 exports for each attachment of the project above.
const NAMES_AND_PATHS = {
  default: {
    'd-plain': { 'd-plain': {} },
    'd-path': { 'd-pathkey': { path: 'img/d-path' } },
    'd-mesh': { 'dm-key': { path: 'img/dm-path' } },
  },
  red: {
    's-slot': {
      's-plain': {},
      's-named': { name: 'red/s-named' },
      's-path': { path: 'red/s-path' },
      's-both': { name: 'red/s-bothname', path: 'img/s-both' },
    },
    's-mesh': {
      'sm-named': { name: 'red/sm-named' },
      'sm-both': { name: 'red/sm-bothname', path: 'img/sm-both' },
      'lm-key': { name: 'red/lm-name', path: 'img/lm-path' },
    },
    's-other': {
      'bb-key': { name: 'red/bb-name' },
      'clip-key': { name: 'red/clip-name' },
      'path-key': { name: 'red/path-name' },
      'point-key': { name: 'red/point-name' },
    },
  },
};

/** Per skin, slot and key: the name and the image path of the attachment, when the JSON gives them. */
function namesAndPaths(json: RigJson) {
  type Named = { name?: string; path?: string };
  return Object.fromEntries(json.skins.map(skin => [skin.name, Object.fromEntries(
    Object.entries((skin.attachments ?? {}) as Record<string, Record<string, Named>>).map(([slot, byKey]) => [slot, Object.fromEntries(
      Object.entries(byKey).map(([key, { name, path }]) => [key, { ...(name === undefined ? {} : { name }), ...(path === undefined ? {} : { path }) }]),
    )]),
  )]));
}

// Written by Spine 3.8.75 itself: a project in which the attachment "guide", the skin "draft" and the animation
// "test" have Export switched off. Spine leaves those three out of its JSON export and exports the attachment
// "body", the skin "final" and the animation "walk".
const SPINE_AUTHORED_NOT_EXPORTED_38_B64 =
  'lVTNbtNAEJ7PsWPnx3GctrRJE+enoYBMAxJIREK0hEqVKi6IN0iVpIpk1ShNBRxA5Tly6SP0AI/UExyQyIVTmLHjVqEhIivtt7OzszPzzY5tX1YuK08azcazb8AaWUAKZVKA7od3/mC40/Pax78UxPBF5bM0CqQCA98fs45U4qEJxAX0vXMiQyAh26RASiAtYMpBRsB2MBqNJuui3RDICxQENoEijvyTqxI5KFugzxS3oLnIhhEEwggCYYRWhSMImPGMgwkPgilpHvmdjzunHudqxKCGR1q46IDhWgnXSjpgH5NUuKQ5XnDvt0oaKlTFFi0b2wY6g3Zv+Mg/G/b6YxXGJxLldHvtl1cYkqZYjxWurpvnUw8cDaSoXF7mr1lQak4ttOz1T9o/Asvlc5K7XpRTkYPXJQkVmlflCpMe1XoqBczvLY5zIXEubtf9+Kzf6f6r8GuG20i4jXl1l3tXXAIKC/SwyKkoOejic9g9DWq0ApWaMERcRYKeAwWWlbewWX6hSGIxQN09jxpz72XUmLL9qzFNypBFWbJlE/lo/WQfrbkuXn1d7EI+CY0/Bp3kvWIiQ5/zornmlNb7tvc9onVwQ+sQuxGrQ7wOWc3P6H9IiYtFpJ4uSQpCaj93YIS9WU8yK5Nl0zYfZ1jO8rzDc53nBuUZC2/A77wZYDHAUoBOgOUAKwFWqRbfQp3v3PX2t73q/dvV414J6KikP5DuuR5Bg3Lqs1pLtNlZnS26FVpF+OcrorQNcniWZ+0qYled1dVExymyNVI36j8=';

const NOT_EXPORTED = { attachments: ['guide'], skins: ['draft'], animations: ['test'] };

/** The names of what Spine keeps out of its exports of a project. */
function notExported(skeleton: ReturnType<typeof parseSpine38Buffer>['skeletons'][number]) {
  const attachments = [...skeleton.defaultAttachments, ...skeleton.skins.flatMap(skin => skin.attachments ?? [])];
  return {
    attachments: attachments.filter(attachment => attachment.exported === false).map(attachment => attachment.name),
    skins: skeleton.skins.filter(skin => skin.exported === false).map(skin => skin.name),
    animations: skeleton.animations.filter(animation => animation.exported === false).map(animation => animation.name),
  };
}

// Written by Spine 3.8.75 itself: a bone, an attachment and keys whose values need more than six decimals, such
// as x 2.1450005. Spine exports that x as 2.15; stored as 2.145 it would export it as 2.14.
const SPINE_AUTHORED_FLOATS_38_B64 =
  'xZRPTxNRFMXPmb+dTmdeK8ifUtpSsFEbkMQQGxOZEhbGnRrZdQMJGhKgBNC4MIh+AL8AiYnbbuzGrfIJ3MnGxA0hJq5McOHCOObOUJsqNuycxe/lnXm597x733uZVrFVvDpVnbr2hjwPRbosQCPvrzYWt7cmNzYbS0cadU5dWVlbfLC89dpQ1FLMwiA3G41vGnUYAGAKLIEd7AIJgSPTpMAVpASe/PAFmTz39vbCQVGHBMOCrGCEzHGpsX40ijwLitjBSc7nSxr1xL8zBi+tO8mac7Plvm02m6naLfXRE80P5o/r7Yw3fhx8ijO+mz+uxxndXKqTzFJkhWkreFE9tPf96qEEpxM8DX8mZ5vNpjtXBFICj8/8PMMwDEEvMril+TqNWDPjwSYTcCp9yTwBhG48pLADcmXtswGTRYxxHLYiz9GWOGuNR0eaIvtooEBfU9T76aBEZjVF7S4zKHFCE+86NUO2ZMoercCvHtrBk4MvCdH+aIEHHwppZGTSjjH3VWLQmN1tFzWotYu6P/n9Xq8Y0n0TFmwkcOJvuOOvEvu7fGpo6ZIjXepprxLbOz3EzCvVcmoLCwtndzfUcTfdy50cGkcK2tPddC93clKc4MOZ3BnUYdKivUoLIDRDh6EIU05EIaGIpCI8RXoDviLSihhQxKAihjCsiOxtEhiJmIs4GjEfsRCxGHEMJb7X5q/X5XYv1x//16++sr7xcHucE4q4sDpT/nv/uHiKtoOo8gbsS3KZfn/RK+DB71aVqOluLSNaH/oZP385jpaJfJkodK8ryrqxbq0k2jgnygTdjvwL';

/** The 32-bit floats a project stores for its bones, attachments and bone keys. */
function storedFloats(project: Buffer) {
  const [skeleton] = parseSpine38Buffer(project).skeletons;
  const keys = skeleton.animations.flatMap(animation => animation.groups.flatMap(group => group.timelines.flatMap(
    timeline => timeline.keys.map(key => JSON.stringify([timeline.channel?.ordinal, key.frame, key.v1, key.v2, key.cx1, key.cy1, key.cx2, key.cy2])))));
  return {
    bones: skeleton.bones.map(bone => [bone.name, bone.length, bone.x, bone.y, bone.rotation, bone.scaleX, bone.scaleY, bone.shearX, bone.shearY]),
    attachments: skeleton.defaultAttachments.map(att => [att.name, att.x, att.y, att.rotation, att.scaleX, att.scaleY]),
    keys: keys.sort(),
  };
}

type ConstraintJson = Record<string, unknown> & { name: string };
type RigJson = {
  bones: ConstraintJson[]; ik?: ConstraintJson[]; transform?: ConstraintJson[]; path?: ConstraintJson[];
  skins: ConstraintJson[];
  animations: Record<string, Record<string, Record<string, unknown>>>;
};

// Written by Spine 3.8.75 itself: the mesh "zeros" is bound to the bones A, B, D and C in that order. Its four
// vertices have weight on one bone each (C, A, B, C) and D weighs on none, so what Spine exports does not tell the
// order. The corners are at (0, 0), (40, 0), (40, 40) and (0, 40) in the world; A is at (10, 0), B at (20, 0) and
// turned 90 degrees, C at (30, 5), D at (0, 50). The mesh "plain" is bound to C, A and B.
const SPINE_AUTHORED_BIND_ORDER_38_B64 =
  'xVU9b9NQFD3n+cVxazsv7neTNHHTEsFAGJAK6lBoikRHBsYuVM1QqWqqqEiIoQL+Rpf8hA6wU2b+BiuqgD3oOjZxWhdKK8EbzouP7/G5vufJCU7Ck/B+82HzwQdyGoZ0WYMit3f3d+52ujvtb4oWP6uN1a2Dbme7vfXqP66t3f2Dl4faMOexBE12O50fihY0AOQEbIH8ozeAIzAml+MCroAn4MuNgkBQ5fHxcX9W2DmBeYGSQJmscLuz/2UBVdYMcYTY8926ouX8wXE9/HtHt+JdNGtdxayXmLXe38hs4ypmZ4D7uHfzN3tyBbMouNbm9c1sQ9Vk2QvoIF6iT/b0b/8ebShYEUGoAt8WJcZAoIQy6sgXnSId2FBKa3vQokhdgYmUx2VrUmBKqqcFKk+p0azR0PJmvII3oQz1ChUCWklrUTcB7dMz4GPv4iPj8vSbSXlyW+K6pDyRpMuT1QqB096v8qxmWt7FZqyAMvoq+/1+H/Ql6IO9F7tflWNRD+jcYMuTDsaatfEqAfTdwebhCLFEI8cQi1zCdQOs/5v81mioJT2v5M0ME9RpYTxn5zQccutxmp82gSTdWJqedzxz53yS2QdBpyeUSM+n+hvp+YYvc0tOQFbir9vdzveMxFcl8LWswCPFMPC8IRxDjBvCN1T+iv+8YIiiIWYMMWuIOcwbovSMBMoRViJciLAaYS3CMMJF1O0lLhvi1p6cd0JpC9oQOUM0MrjbGdwRlOSgkb/D9Diib5aPwihrhC2OcoFwk5ji4F+3woUGUW0QtdG6UOoWR7m6cEtcbhB0h/RP';

/** The bones a weighted attachment is bound to, in order, and each vertex in the space of every one of them. */
function bindingOf(project: Buffer, name: string) {
  const [skeleton] = parseSpine38Buffer(project).skeletons;
  const weights = skeleton.defaultAttachments.find(attachment => attachment.name === name)!.weights!;
  return {
    bones: weights.bones.map(bone => bone.name),
    coords: weights.vertices.map(vertex => Array.from(vertex.coords, value => Math.round(value * 1000) / 1000 + 0)),
  };
}

/** Open a project that Spine wrote and save it in place without edits, the way Ctrl+S does. */
async function saveUnedited(fixture: string, edit: (doc: ReturnType<typeof readSpineJson>['doc']) => void = () => {}): Promise<Buffer> {
  const projectPath = join(await makeTempDir(), 'project.spine');
  await writeFile(projectPath, Buffer.from(fixture, 'base64'));
  const loaded = await importNativeSpine38Project(projectPath);
  const [{ name: skeletonName, json }] = loaded.skeletons;
  const source = { path: projectPath, revision: loaded.nativeRevision! };
  const { doc } = readSpineJson(json);
  edit(doc);
  await saveNativeSpine38Project({ projectPath, source, skeletonName, doc, images: [] });
  return readFile(projectPath);
}

/** What Bonework reads from a project, as Spine JSON. */
function readProject(project: Buffer): RigJson {
  const { skeletons, version, fps } = parseSpine38Buffer(project);
  return skeletonToSpine38Json(skeletons[0], version, fps, 'images') as RigJson;
}

/** What Bonework reads back from the project it writes for a Spine JSON. */
function writeAndRead(json: string): RigJson {
  return readProject(writeSpine38Buffer([{ name: 'hero', doc: readSpineJson(json).doc }], 30));
}

/** The settings of each constraint by name, without the bones, target and order every constraint has. */
function settingsByName(constraints: ConstraintJson[] | undefined, keep: string[] = []) {
  return Object.fromEntries((constraints ?? []).map(({ name, order, bones, target, ...settings }) => (
    [name, { ...settings, ...(keep.includes('bones') ? { bones, target } : {}) }])));
}

/**
 * The same project in the layout Spine 3.8.55 saves: marked 0x10 instead of 0x11 and without the flag that
 * 3.8.75 writes after the version. The 21 example projects that ship with Spine 3.8.75 are saved this way.
 */
function asSavedBySpine3855(project: Buffer): Buffer {
  const raw = inflateRawSync(project);
  const header3875 = Buffer.from([0x11, 0xb0, 0x20, 0xb0, 0x20, 0x33, 0x2e, 0x38, 0x2e, 0x37, 0xb5, 0x01]);
  expect(raw.subarray(0, header3875.length).equals(header3875)).toBe(true);
  const header3855 = Buffer.from([0x10, 0xb0, 0x20, 0xb0, 0x20, 0x33, 0x2e, 0x38, 0x2e, 0x35, 0xb5]);
  return deflateRawSync(Buffer.concat([header3855, raw.subarray(header3875.length)]));
}

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function floatsBE(values: number[]): Buffer {
  const bytes = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => bytes.writeFloatBE(value, i * 4));
  return bytes;
}

async function makeTempDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'bonework-native38-test-'));
  roots.push(root);
  return root;
}

function writeKryoAscii(text: string): Buffer {
  const buf = Buffer.from(text, 'latin1');
  buf[buf.length - 1] |= 0x80;
  return buf;
}

test('imports a multi-skeleton Spine 3.8 .spine file natively without Spine CLI', async () => {
  const root = await makeTempDir();
  const spinePath = join(root, 'multiple.spine');
  await mkdir(join(root, 'Images'));
  await writeFile(spinePath, Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64'));

  const result = await importNativeSpine38Project(spinePath);
  expect(result.skeletons).toHaveLength(2);
  expect(result.skeletons.map(s => ({
    name: s.name,
    boneCount: s.boneCount,
    animationCount: s.animationCount,
  }))).toEqual([
    { name: 'alpha', boneCount: 2, animationCount: 1 },
    { name: 'beta', boneCount: 2, animationCount: 1 },
  ]);

  // Verify Bonework's Spine JSON reader and pose engine evaluate both skeletons cleanly
  for (const [idx, sk] of result.skeletons.entries()) {
    const parsed = readSpineJson(sk.json);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.doc.bones.map(b => b.name)).toEqual(['root', 'body']);
    expect(parsed.doc.animations).toHaveLength(1);
    expect(parsed.doc.animations[0].name).toBe(idx === 0 ? 'alpha-move' : 'beta-move');

    const p0 = poseAt(parsed.doc, parsed.doc.animations[0], 0);
    const p1 = poseAt(parsed.doc, parsed.doc.animations[0], 1);
    // Torso rotates by +45 degrees from t=0 to t=1 in both alpha-move and beta-move
    const angle0 = Math.atan2(p0.world[1].c, p0.world[1].a) * 180 / Math.PI;
    const angle1 = Math.atan2(p1.world[1].c, p1.world[1].a) * 180 / Math.PI;
    expect(Math.abs(((angle1 - angle0 + 540) % 360) - 180)).toBeCloseTo(45, 2);
  }
});

test('resolves case-insensitive Images/ directory next to the .spine file when recorded path is absent', async () => {
  const root = await makeTempDir();
  const spinePath = join(root, 'case-check.spine');
  const upperImages = join(root, 'Images');
  await mkdir(upperImages);
  await writeFile(spinePath, Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64'));

  const result = await importNativeSpine38Project(spinePath);
  const parsedJson = JSON.parse(result.skeletons[0].json);
  expect(parsedJson.skeleton.images).toBe(upperImages.replace(/\\/g, '/'));
});

test('throws UnsupportedNativeSpineError for non-DEFLATE or Spine 4.x headers so CLI fallback can run', async () => {
  const root = await makeTempDir();
  const invalidPath = join(root, 'corrupt.spine');
  await writeFile(invalidPath, 'not a deflate stream', 'utf8');
  await expect(importNativeSpine38Project(invalidPath)).rejects.toBeInstanceOf(UnsupportedNativeSpineError);

  const spine4Header = Buffer.concat([
    writeKryoAscii('\x110'),
    writeKryoAscii(' 0'),
    writeKryoAscii(' 4.2.36'),
    Buffer.from([0x01, 0x00]),
  ]);
  const spine4Compressed = deflateRawSync(spine4Header);
  expect(() => parseSpine38Buffer(spine4Compressed)).toThrow(UnsupportedNativeSpineError);
  expect(() => parseSpine38Buffer(spine4Compressed)).toThrow(/4\.2\.36/);
});

test('validates input path before reading', async () => {
  await expect(importNativeSpine38Project('relative.spine')).rejects.toThrow('absolute path');
  await expect(importNativeSpine38Project(resolve('wrong.json'))).rejects.toThrow('.spine');
});

test('native save edits only the chosen skeleton and rejects stale or unreadable destinations', async () => {
  const root = await makeTempDir();
  const projectPath = join(root, 'Multiple.spine');
  const original = Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64');
  await writeFile(projectPath, original);
  const loaded = await importNativeSpine38Project(projectPath);
  const doc = readSpineJson(loaded.skeletons[1].json).doc;
  doc.bones[1].x = 123;
  const input = { projectPath, source: { path: projectPath, revision: loaded.nativeRevision! }, skeletonName: 'beta', doc, images: [] };
  const revision = await saveNativeSpine38Project(input);
  const after = await importNativeSpine38Project(projectPath);
  expect(after.nativeRevision).toBe(revision);
  expect(after.skeletons.map(s => s.name)).toEqual(['alpha', 'beta']);
  expect(JSON.parse(after.skeletons[0].json).animations).toEqual(JSON.parse(loaded.skeletons[0].json).animations);
  expect(JSON.parse(after.skeletons[1].json).bones[1].x).toBe(123);
  expect(await readFile(projectPath + '.bak')).toEqual(original);
  await expect(saveNativeSpine38Project(input)).rejects.toThrow('changed on disk');
  await writeFile(projectPath, 'not a project');
  await expect(saveNativeSpine38Project(input)).rejects.toThrow();
  expect(await readFile(projectPath, 'utf8')).toBe('not a project');
});

test('native save separates draw order from event groups and keeps exact frame times', async () => {
  const projectPath = join(await makeTempDir(), 'events.spine');
  const { doc } = readSpineJson(JSON.stringify({
    skeleton: { spine: '3.8.75', fps: 30 },
    bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root' }],
    skins: [{ name: 'default', attachments: {} }],
    events: { shoot: {}, hit: {} },
    animations: { attack: {
      drawOrder: [{ time: 0 }],
      events: [{ time: 10 / 30, name: 'shoot' }, { time: 0.8, name: 'hit', int: 42 }],
    } },
  }));
  const payload = { projectPath, skeletonName: 'hero', doc, images: [] };
  await saveNativeSpine38Project(payload);
  const bytes = await readFile(projectPath);
  const groups = parseSpine38Buffer(bytes).skeletons[0].animations[0].groups;
  expect(groups.map(g => g.timelines.map(t => t.channel?.ordinal))).toEqual([[40], [36], [36]]);
  const sk = (await importNativeSpine38Project(projectPath)).skeletons[0];
  expect(JSON.parse(sk.json).animations.attack.events).toEqual([
    { time: 10 / 30, name: 'shoot' }, { time: 0.8, name: 'hit', int: 42 },
  ]);
  doc.animations[0].preserved.unknownChannel = [{ time: 0 }];
  await expect(saveNativeSpine38Project(payload)).rejects.toThrow(/structure/);
  expect(await readFile(projectPath)).toEqual(bytes);
});

test('refuses image traversal and leaves existing artwork and project bytes alone', async () => {
  const root = await makeTempDir();
  const projectPath = join(root, 'Multiple.spine');
  const original = Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64');
  await writeFile(projectPath, original);
  const loaded = await importNativeSpine38Project(projectPath);
  const doc = readSpineJson(loaded.skeletons[0].json).doc;
  const input = { projectPath, source: { path: projectPath, revision: loaded.nativeRevision! }, skeletonName: 'alpha', doc };
  await expect(saveNativeSpine38Project({ ...input, images: [['../escape', new Uint8Array()]] })).rejects.toThrow('Invalid image');
  await mkdir(join(root, 'images'));
  const image = join(root, 'images', 'a.png');
  await writeFile(image, 'artist file');
  await expect(saveNativeSpine38Project({ ...input, images: [['a', new Uint8Array([1])]] })).rejects.toThrow();
  expect(await readFile(image, 'utf8')).toBe('artist file');
  expect(await readFile(projectPath)).toEqual(original);
});

// The studio fixture records ./alpha-images/ and ./beta-images/; a dev's copy of the project has only those folders.
async function openBetaInPlace() {
  const root = await makeTempDir();
  const projectPath = join(root, 'Multiple.spine');
  await writeFile(projectPath, Buffer.from(SYNTHETIC_MULTI_SPINE_38_B64, 'base64'));
  const loaded = await importNativeSpine38Project(projectPath);
  const doc = readSpineJson(loaded.skeletons[1].json).doc;
  return { root, projectPath, input: { projectPath, source: { path: projectPath, revision: loaded.nativeRevision! }, skeletonName: 'beta', doc } };
}
const imagesPaths = async (projectPath: string) =>
  parseSpine38Buffer(await readFile(projectPath)).skeletons.map(sk => [sk.name, sk.imagesPath]);

test('saving a .spine in place keeps the images folder recorded for every skeleton', async () => {
  const { projectPath, input } = await openBetaInPlace();
  await saveNativeSpine38Project({ ...input, images: [] });
  expect(await imagesPaths(projectPath)).toEqual([['alpha', './alpha-images/'], ['beta', './beta-images/']]);
});

test('saving a .spine in place adds new images to the edited skeleton\'s own images folder', async () => {
  const { root, input } = await openBetaInPlace();
  const art = encodePng({ width: 1, height: 1, data: new Uint8Array([255, 0, 0, 255]) });
  await saveNativeSpine38Project({ ...input, images: [['new-art', art]] });
  expect(await readFile(join(root, 'beta-images', 'new-art.png'))).toEqual(Buffer.from(art));
  expect(existsSync(join(root, 'images'))).toBe(false);
});

// Spine 3.8.75 stores the bounds as a Java float[4]: tag 0x18, new-object marker, length + 1, four floats
// (bytes "18 01 05 ..." in a project Spine saved). Any other length makes Spine reject the project.
test('writes the skeleton bounds as the float[4] Spine 3.8.75 reads', () => {
  const { doc } = readSpineJson(JSON.stringify({
    skeleton: { spine: '3.8.75' }, bones: [{ name: 'root' }], skins: [{ name: 'default', attachments: {} }],
  }));
  const bounds = { x: -79.5, y: -53.25, w: 155.5, h: 115.75 };
  const project = inflateRawSync(writeSpine38Buffer([{ name: 'hero', doc, bounds }]));
  const floats = floatsBE([bounds.x, bounds.y, bounds.w, bounds.h]);
  expect(project.includes(Buffer.concat([Buffer.from([0x18, 0x01, 0x05]), floats]))).toBe(true);
});

test('reads the setup shear of a bone as Spine 3.8.75 writes it', () => {
  const { skeletons, version, fps } = parseSpine38Buffer(Buffer.from(SPINE_AUTHORED_SHEAR_38_B64, 'base64'));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as {
    bones: Record<string, unknown>[]; animations: Record<string, { bones: Record<string, unknown> }>;
  };
  expect(json.bones.find(bone => bone.name === 'sheared')).toMatchObject({
    x: 11, y: 12, rotation: 13, scaleX: 1.4, scaleY: 0.6, shearX: 15, shearY: 26,
  });
  expect(json.bones.find(bone => bone.name === 'plain')).not.toHaveProperty('shearX');
  expect(json.animations.move.bones.plain).toEqual({ shear: [{ x: 7, y: 8 }, { time: 1, x: 9, y: 10 }] });
});

test('writes the setup shear of a bone where Spine 3.8.75 keeps it', () => {
  const { doc } = readSpineJson(JSON.stringify({
    skeleton: { spine: '3.8.75' },
    bones: [{ name: 'root' }, { name: 'sheared', parent: 'root', shearX: 15, shearY: 26 }],
  }));
  const { skeletons, version, fps } = parseSpine38Buffer(writeSpine38Buffer([{ name: 'hero', doc }]));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as { bones: Record<string, unknown>[] };
  expect(json.bones.find(bone => bone.name === 'sheared')).toMatchObject({ shearX: 15, shearY: 26 });
});

test('reads deform keys longer than one 128-value block as Spine 3.8.75 writes them', () => {
  const { skeletons, version, fps } = parseSpine38Buffer(Buffer.from(SPINE_AUTHORED_DEFORM_BLOCKS_38_B64, 'base64'));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as DeformJson;
  expect(json.animations.wave.deform.default.disc.disc).toEqual(DISC_DEFORM_KEYS);
});

test('writes deform keys longer than one 128-value block in the blocks Spine 3.8.75 reads', () => {
  const { doc } = readSpineJson(discSkeletonJson());
  const { skeletons, version, fps } = parseSpine38Buffer(writeSpine38Buffer([{ name: 'hero', doc }], 30));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as DeformJson;
  expect(json.animations.wave.deform.default.disc.disc).toEqual(DISC_DEFORM_KEYS);
});

test('reads draw order keys as the slot offsets Spine 3.8.75 writes', () => {
  const { skeletons, version, fps } = parseSpine38Buffer(Buffer.from(SPINE_AUTHORED_DRAW_ORDER_38_B64, 'base64'));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as DrawOrderJson;
  expect(json.animations.shuffle.drawOrder).toEqual(DRAW_ORDER_KEYS);
});

test('writes draw order keys as the slot offsets Spine 3.8.75 reads', () => {
  const { doc } = readSpineJson(DRAW_ORDER_JSON);
  const { skeletons, version, fps } = parseSpine38Buffer(writeSpine38Buffer([{ name: 'hero', doc }], 30));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as DrawOrderJson;
  expect(json.animations.shuffle.drawOrder).toEqual(DRAW_ORDER_KEYS);
});

test('reads a project in which a skin is selected in Spine', () => {
  const { skeletons, version, fps } = parseSpine38Buffer(Buffer.from(SPINE_AUTHORED_SELECTED_SKIN_38_B64, 'base64'));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as { skins: unknown[]; bones: unknown[] };
  expect(json.skins).toEqual(SELECTED_SKIN_SKINS);
  expect(json.bones).toHaveLength(41);
});

test('saving a .spine keeps the skin that is selected in Spine', async () => {
  const projectPath = join(await makeTempDir(), 'skins.spine');
  await writeFile(projectPath, Buffer.from(SPINE_AUTHORED_SELECTED_SKIN_38_B64, 'base64'));
  const loaded = await importNativeSpine38Project(projectPath);
  const [{ name: skeletonName, json }] = loaded.skeletons;
  const source = { path: projectPath, revision: loaded.nativeRevision! };
  await saveNativeSpine38Project({ projectPath, source, skeletonName, doc: readSpineJson(json).doc, images: [] });
  expect(parseSpine38Buffer(await readFile(projectPath)).skeletons[0].selectedSkin?.name).toBe('red');
});

test('reads which attachments, skins and animations Spine keeps out of its exports', () => {
  const [skeleton] = parseSpine38Buffer(Buffer.from(SPINE_AUTHORED_NOT_EXPORTED_38_B64, 'base64')).skeletons;
  expect(notExported(skeleton)).toEqual(NOT_EXPORTED);
});

test('saving a .spine keeps out of the exports of Spine what was kept out of them before', async () => {
  const projectPath = join(await makeTempDir(), 'hidden.spine');
  await writeFile(projectPath, Buffer.from(SPINE_AUTHORED_NOT_EXPORTED_38_B64, 'base64'));
  const loaded = await importNativeSpine38Project(projectPath);
  const [{ name: skeletonName, json }] = loaded.skeletons;
  const source = { path: projectPath, revision: loaded.nativeRevision! };
  await saveNativeSpine38Project({ projectPath, source, skeletonName, doc: readSpineJson(json).doc, images: [] });
  expect(notExported(parseSpine38Buffer(await readFile(projectPath)).skeletons[0])).toEqual(NOT_EXPORTED);
});

test('writes values that were not edited as the same 32-bit floats Spine stored', () => {
  const project = Buffer.from(SPINE_AUTHORED_FLOATS_38_B64, 'base64');
  const { skeletons, version, fps } = parseSpine38Buffer(project);
  const json = JSON.stringify(skeletonToSpine38Json(skeletons[0], version, fps, 'images'));
  const saved = writeSpine38Buffer([{ name: skeletons[0].name, doc: readSpineJson(json).doc }], fps);
  expect(storedFloats(saved)).toEqual(storedFloats(project));
});

// Spine's project import leaves "t-skin" bound to skins that no longer list it. Spine still exports it as a
// skin constraint, which the runtimes apply only with a skin that lists it; unbound, they would always apply it.
test('saving a .spine keeps a constraint bound to skins that no skin lists', async () => {
  const projectPath = join(await makeTempDir(), 'reimported.spine');
  await writeFile(projectPath, Buffer.from(SPINE_REIMPORTED_TRANSFORM_38_B64, 'base64'));
  const loaded = await importNativeSpine38Project(projectPath);
  const [{ name: skeletonName, json }] = loaded.skeletons;
  const source = { path: projectPath, revision: loaded.nativeRevision! };
  await saveNativeSpine38Project({ projectPath, source, skeletonName, doc: readSpineJson(json).doc, images: [] });
  const saved = readProject(await readFile(projectPath));
  expect(settingsByName(saved.transform)).toEqual(TRANSFORM_SETTINGS);
  expect(saved.skins.find(skin => skin.name === 's')).toEqual({ name: 's' });
});

test('reads a project in the layout Spine 3.8.55 saves', () => {
  const project = Buffer.from(SPINE_AUTHORED_PATH_38_B64, 'base64');
  const older = parseSpine38Buffer(asSavedBySpine3855(project));
  expect(older.version).toBe('3.8.55');
  expect(skeletonToSpine38Json(older.skeletons[0], '3.8.75', older.fps, 'images')).toEqual(readProject(project));
});

test('reads the settings of IK constraints from the fields Spine 3.8.75 keeps them in', () => {
  expect(settingsByName(readProject(Buffer.from(SPINE_AUTHORED_IK_38_B64, 'base64')).ik, ['bones'])).toEqual(IK_SETTINGS);
});

test('reads compress, stretch and softness of IK keys as Spine 3.8.75 writes them', () => {
  const keys = readProject(Buffer.from(SPINE_AUTHORED_IK_KEYS_38_B64, 'base64')).animations.move.ik.reach;
  expect(keys).toEqual(IK_KEYS);
});

test('reads the settings and keys of transform constraints as Spine 3.8.75 writes them', () => {
  const json = readProject(Buffer.from(SPINE_AUTHORED_TRANSFORM_38_B64, 'base64'));
  expect(settingsByName(json.transform)).toEqual(TRANSFORM_SETTINGS);
  expect(json.animations.move.transform['t-rotate']).toEqual(TRANSFORM_KEYS);
});

test('reads the settings and keys of path constraints as Spine 3.8.75 writes them', () => {
  const json = readProject(Buffer.from(SPINE_AUTHORED_PATH_38_B64, 'base64'));
  expect(settingsByName(json.path)).toEqual(PATH_SETTINGS);
  expect(json.animations.move.path['p-values']).toEqual(PATH_KEYS);
});

// Spine 3.8.75 exports a skin bone only in the bone list of its skin, never with "skin": true on the bone.
test('reads a bone that belongs to a skin the way Spine 3.8.75 exports it', () => {
  const json = readProject(Buffer.from(SPINE_AUTHORED_PATH_38_B64, 'base64'));
  expect(json.skins.find(skin => skin.name === 's')).toMatchObject({ bones: ['sb'], path: ['p-skin'] });
  expect(json.bones.filter(bone => bone.skin)).toEqual([]);
});

test('reads a constraint as skin-bound from its own skins, also when no skin lists it', () => {
  const json = readProject(Buffer.from(SPINE_REIMPORTED_TRANSFORM_38_B64, 'base64'));
  expect(settingsByName(json.transform)).toEqual(TRANSFORM_SETTINGS);
  expect(json.skins.find(skin => skin.name === 's')).toEqual({ name: 's' });
});

test('writes the settings of IK constraints into the fields Spine 3.8.75 keeps them in', () => {
  expect(settingsByName(writeAndRead(IK_JSON).ik, ['bones'])).toEqual(IK_SETTINGS);
});

// Spine saves the pose next to each setup value. In setup mode the two are equal, as in the IK constraints
// of its own example projects: "04 <bend> 05 <mix> 06 <mix> 08 <bend> 09 <stretch> 0a <stretch> ...".
test('writes the pose of an IK constraint equal to its setup, like Spine 3.8.75 in setup mode', () => {
  const { doc } = readSpineJson(JSON.stringify({
    skeleton: { spine: '3.8.75' },
    bones: [{ name: 'root' }, { name: 'arm', parent: 'root', length: 50 }, { name: 'hand', parent: 'root', x: 90 }],
    ik: [{ name: 'reach', bones: ['arm'], target: 'hand', mix: 0.25, softness: 7.5, bendPositive: false, compress: true, uniform: true }],
  }));
  const project = inflateRawSync(writeSpine38Buffer([{ name: 'hero', doc }], 30));
  const quarter = floatsBE([0.25]), soft = floatsBE([7.5]);
  const fields = Buffer.concat([
    Buffer.from([0x04, 0x01, 0x05]), quarter, Buffer.from([0x06]), quarter,
    Buffer.from([0x08, 0x01, 0x09, 0x00, 0x0a, 0x00, 0x0b, 0x01, 0x0c, 0x01, 0x0d, 0x01, 0x0e]), soft, Buffer.from([0x0f]), soft,
  ]);
  expect(project.includes(fields)).toBe(true);
});

test('writes compress, stretch and softness of IK keys as Spine 3.8.75 reads them', () => {
  expect(writeAndRead(IK_KEYS_JSON).animations.move.ik.reach).toEqual(IK_KEYS);
});

test('writes the settings and keys of transform constraints as Spine 3.8.75 reads them', () => {
  const json = writeAndRead(TRANSFORM_JSON);
  expect(settingsByName(json.transform)).toEqual(TRANSFORM_SETTINGS);
  expect(json.animations.move.transform['t-rotate']).toEqual(TRANSFORM_KEYS);
});

test('writes the settings and keys of path constraints as Spine 3.8.75 reads them', () => {
  const json = writeAndRead(PATH_JSON);
  expect(settingsByName(json.path)).toEqual(PATH_SETTINGS);
  expect(json.animations.move.path['p-values']).toEqual(PATH_KEYS);
});

test('writes a bone that belongs to a skin into the bone list of that skin', () => {
  expect(writeAndRead(PATH_JSON).skins.find(skin => skin.name === 's')).toMatchObject({ bones: ['sb'], path: ['p-skin'] });
});

// In every project Spine 3.8.75 wrote, the byte after bone field 0x1d and after transform constraint field 0x0f
// is 0, also for bones and constraints that belong to a skin. Only the skin lists say what is skin-bound.
test('marks skin-bound bones and constraints only through the skins, as Spine 3.8.75 does', () => {
  const count = (project: Buffer, bytes: number[]) => {
    let found = 0;
    for (let at = project.indexOf(Buffer.from(bytes)); at >= 0; at = project.indexOf(Buffer.from(bytes), at + 1)) found++;
    return found;
  };
  const bones = inflateRawSync(writeSpine38Buffer([{ name: 'hero', doc: readSpineJson(PATH_JSON).doc }], 30));
  expect(count(bones, [0x1d, 0x00, 0x1e, 0x01, 0x1f, 0x0f, 0x01])).toBe(9);
  expect(count(bones, [0x1d, 0x01, 0x1e, 0x01, 0x1f, 0x0f, 0x01])).toBe(0);
  const transforms = inflateRawSync(writeSpine38Buffer([{ name: 'hero', doc: readSpineJson(TRANSFORM_JSON).doc }], 30));
  expect(count(transforms, [0x0e, 0, 0, 0, 0, 0x0f, 0x00, 0x10])).toBe(7);
  expect(count(transforms, [0x0e, 0, 0, 0, 0, 0x0f, 0x01, 0x10])).toBe(0);
});

test('reads every bone influence of a weighted mesh that Spine 3.8.75 exports, also negative and tiny weights', () => {
  expect(clothOf(readProject(Buffer.from(SPINE_AUTHORED_WEIGHTS_38_B64, 'base64')))).toEqual({
    vertices: [1, 1, 5, 6, 1, 2, 1, 9, 10, 0.75, 2, 7, 8, 0.25, 2, 2, 11, 12, 1.00135, 3, 13, 14, -0.00135, 2, 2, 15, 16, 1, 3, 17, 18, 0],
    deform: [1, 2, 5, 6, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14],
  });
});

test('writes a weighted mesh and its deform keys with every vertex keeping its bones in the same order', () => {
  expect(clothOf(writeAndRead(WEIGHTS_JSON))).toEqual({
    vertices: [...WEIGHTS_VERTICES.slice(0, -1), 0],
    deform: WEIGHTS_DEFORM,
  });
});

test('saving a .spine keeps the order in which the bones of a weighted mesh are bound, also a bone without weight', async () => {
  const saved = await saveUnedited(SPINE_AUTHORED_BIND_ORDER_38_B64);
  expect(bindingOf(saved, 'zeros').bones).toEqual(['A', 'B', 'D', 'C']);
  expect(bindingOf(saved, 'plain').bones).toEqual(['C', 'A', 'B']);
});

test('saving a .spine keeps where Spine holds a vertex in the space of a bone that has no weight on it', async () => {
  const saved = await saveUnedited(SPINE_AUTHORED_BIND_ORDER_38_B64);
  // Spine places a vertex by these numbers when weight is painted onto the bone later. For the first vertex it
  // holds the corner (0, 0) in the space of all four bones; for the others it holds nothing but the weighing bone.
  expect(bindingOf(saved, 'zeros').coords).toEqual([
    [-10, 0, 0, 20, 0, -50, -30, -5],
    [30, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 40, -20, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, -30, 35],
  ]);
  expect(bindingOf(saved, 'zeros')).toEqual(bindingOf(Buffer.from(SPINE_AUTHORED_BIND_ORDER_38_B64, 'base64'), 'zeros'));
});

test('a vertex moved in Bonework is saved at its new place in the space of every bound bone', async () => {
  const saved = await saveUnedited(SPINE_AUTHORED_BIND_ORDER_38_B64, doc => {
    const mesh = doc.skins[0].entries.find(entry => entry.key === 'zeros')!.attachment;
    if (mesh.type !== 'mesh' || !mesh.vertices.weighted) throw new Error('expected a weighted mesh');
    // The second corner weighs on A alone, which is at (10, 0): from (40, 0) to (45, 10) in the world.
    mesh.vertices.influences[1].xs[0] = 35;
    mesh.vertices.influences[1].ys[0] = 10;
  });
  const { bones, coords } = bindingOf(saved, 'zeros');
  expect(bones).toEqual(['A', 'B', 'D', 'C']);
  // B is at (20, 0) turned 90 degrees, D at (0, 50), C at (30, 5).
  expect(coords[1]).toEqual([35, 10, 10, -25, 45, -40, 15, 5]);
  expect(coords[0]).toEqual([-10, 0, 0, 20, 0, -50, -30, -5]);
});

test('an export from Bonework leaves out what Spine keeps out of its exports', async () => {
  const json = JSON.stringify(readProject(Buffer.from(SPINE_AUTHORED_NOT_EXPORTED_38_B64, 'base64')));
  const { doc } = readSpineJson(json);
  // Renamed in Bonework: the switch belongs to the skin, the animation and the attachment, not to their names.
  doc.skins.find(skin => skin.name === 'draft')!.name = 'sketch';
  doc.animations.find(animation => animation.name === 'test')!.name = 'trial';
  const out = await exportSkeleton(doc, async () => encodePng({ width: 2, height: 2, data: new Uint8Array(16).fill(255) }),
    { ...DEFAULT_EXPORT_SETTINGS, name: 'hidden' });
  const exported = JSON.parse(out.files[0].data as string) as {
    slots: { name: string; attachment?: string }[]; skins: { name: string; attachments: Record<string, unknown> }[];
    animations: Record<string, unknown>;
  };
  // Spine 3.8.75 exports this project without the attachment "guide", the skin "draft" and the animation "test".
  expect(exported.slots.map(slot => [slot.name, slot.attachment])).toEqual([['body-slot', 'body'], ['guide-slot', undefined]]);
  expect(exported.skins.map(skin => [skin.name, Object.keys(skin.attachments)])).toEqual([['default', ['body-slot']], ['final', ['body-slot']]]);
  expect(Object.keys(exported.animations)).toEqual(['walk']);
  expect(parseAtlas(out.files[1].data as string).flatMap(page => page.regions).map(region => region.name).sort()).toEqual(['body', 'final/outfit']);
});

test('saving a .spine keeps the Export switch of a skin and an animation that were renamed in Bonework', async () => {
  const saved = await saveUnedited(SPINE_AUTHORED_NOT_EXPORTED_38_B64, doc => {
    doc.skins.find(skin => skin.name === 'draft')!.name = 'sketch';
    doc.animations.find(animation => animation.name === 'test')!.name = 'trial';
  });
  expect(notExported(parseSpine38Buffer(saved).skeletons[0])).toEqual({ attachments: ['guide'], skins: ['sketch'], animations: ['trial'] });
});

test('saving a .spine keeps the Export switch of an attachment that was renamed in Bonework', async () => {
  const projectPath = join(await makeTempDir(), 'project.spine');
  await writeFile(projectPath, Buffer.from(SPINE_AUTHORED_NOT_EXPORTED_38_B64, 'base64'));
  const loaded = await importNativeSpine38Project(projectPath);
  const [{ name: skeletonName, json }] = loaded.skeletons;
  const { doc } = readSpineJson(json);
  const renamed = renameAttachment(doc, doc.slots.find(slot => slot.name === 'guide-slot')!.id, 'guide', 'helper');
  await saveNativeSpine38Project({
    projectPath, source: { path: projectPath, revision: loaded.nativeRevision! }, skeletonName, doc: renamed, images: [],
  });
  expect(notExported(parseSpine38Buffer(await readFile(projectPath)).skeletons[0]).attachments).toEqual(['helper']);
});

test('reads the name and the image path of an attachment as the two things Spine 3.8.75 exports', () => {
  expect(namesAndPaths(readProject(Buffer.from(SPINE_AUTHORED_NAMES_38_B64, 'base64')))).toEqual(NAMES_AND_PATHS);
});

test('writes the name and the image path of an attachment so that both come back', () => {
  expect(namesAndPaths(writeAndRead(NAMES_JSON))).toEqual(NAMES_AND_PATHS);
});

// An attachment of the default skin has no placeholder in a project: its name is its key. Spine's own JSON import
// renames such an attachment and empties the slot that showed it; keeping the key keeps the slot and the image.
test('writes a default-skin attachment whose name is not its key under the key, with the image it shows', () => {
  const json = writeAndRead(JSON.stringify({
    skeleton: { spine: '3.8.75' },
    bones: [{ name: 'root' }],
    slots: [{ name: 'body', bone: 'root', attachment: 'body-key' }],
    skins: [{ name: 'default', attachments: { body: { 'body-key': { name: 'img/body', width: 10, height: 10 } } } }],
    animations: {},
  }));
  expect(namesAndPaths(json)).toEqual({ default: { body: { 'body-key': { path: 'img/body' } } } });
  expect((json as unknown as { slots: { attachment?: string }[] }).slots[0].attachment).toBe('body-key');
});

// Spine keeps the positions of an unweighted mesh in its one-bone weights. Moving vertices in setup mode
// leaves the plain vertex array as it was (seen in a studio project), and Spine exports the weights.
test('reads the setup positions of an unweighted mesh from its weights, not the stale vertex array', () => {
  const positions = [1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5];
  const { doc } = readSpineJson(JSON.stringify({
    skeleton: { spine: '3.8.75' }, bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'm' }],
    skins: [{ name: 'default', attachments: { s: { m: {
      type: 'mesh', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], vertices: positions, hull: 4, width: 8, height: 8,
    } } } }],
  }));
  const project = inflateRawSync(writeSpine38Buffer([{ name: 'hero', doc }]));
  const plainArray = project.indexOf(floatsBE(positions));
  expect(plainArray).toBeGreaterThan(0);
  expect(project.indexOf(floatsBE(positions), plainArray + 1)).toBe(-1);
  floatsBE([9, 9, 9, 9, 9, 9, 9, 9]).copy(project, plainArray);
  const { skeletons, version, fps } = parseSpine38Buffer(deflateRawSync(project));
  const json = skeletonToSpine38Json(skeletons[0], version, fps, 'images') as { skins: { attachments: Record<string, Record<string, { vertices: number[] }>> }[] };
  expect(json.skins[0].attachments.s.m.vertices).toEqual(positions);
});

test('Save As .spine into another folder gives the copy its own images folder', async () => {
  const { root, input } = await openBetaInPlace();
  const projectPath = join(root, 'copy', 'Copy.spine');
  const art = encodePng({ width: 1, height: 1, data: new Uint8Array([255, 0, 0, 255]) });
  await saveNativeSpine38Project({ ...input, projectPath, images: [['new-art', art]] });
  expect(await imagesPaths(projectPath)).toEqual([['alpha', '../alpha-images/'], ['beta', './images/']]);
  expect(await readFile(join(root, 'copy', 'images', 'new-art.png'))).toEqual(Buffer.from(art));
});

test('an open path with the short list of lengths that older versions of Bonework kept gets one per knot', () => {
  // Spine replaces a list of another size with zeros, and a path constraint with a fixed position then divides by zero.
  const json = JSON.parse(PATH_JSON) as RigJson, rail = (json.skins[0].attachments as Record<string, Record<string, { lengths: number[] }>>).rail.rail;
  rail.lengths = [100];
  const back = writeAndRead(JSON.stringify(json)).skins.find(skin => skin.name === 'default')!.attachments as Record<string, Record<string, { lengths: number[] }>>;
  expect(back.rail.rail.lengths).toEqual([100, 100]);
});
