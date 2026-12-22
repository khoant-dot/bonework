import { existsSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect,test } from '@playwright/test';
import { launchApp,writeHeroFixture,sidebarTab } from './fixtures';

test('readable controls: independent Y scrub, linked scale, percent opacity, attachment spans and transform gizmos',async()=>{
  const file=writeHeroFixture(mkdtempSync(join(tmpdir(),'bonework-readable-')));
  const {app,page}=await launchApp([file]);
  try {
    await expect(page.locator('.stage-hud')).toHaveText('Setup');
    const title=(await page.locator('.filename').boundingBox())!;
    expect(title.x).toBeLessThan(500);
    await page.locator('.bone-list').getByRole('button',{name:'body',exact:true}).click();
    const fields=page.locator('.transform-properties');
    const y=fields.getByRole('spinbutton',{name:'y',exact:true});
    const handle=fields.locator('.axis-value:has(input[aria-label="y"]) > span');
    const b=(await handle.boundingBox())!;
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();
    await page.mouse.move(b.x+b.width/2+12,b.y+b.height/2);await page.mouse.up();
    await expect(y).toHaveValue('12');
    await expect(fields.getByRole('spinbutton',{name:'x',exact:true})).toHaveValue('10');
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await fields.getByRole('button',{name:'Link scaleX and scaleY',exact:true}).click();
    await fields.getByRole('spinbutton',{name:'scaleX',exact:true}).fill('2');await page.keyboard.press('Tab');
    await expect(fields.getByRole('spinbutton',{name:'scaleY',exact:true})).toHaveValue('2');
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await page.getByRole('button',{name:'Rotate (C)',exact:true}).click();
    const ring=(await page.locator('.rotation-ring').boundingBox())!;
    const cx=ring.x+ring.width/2,cy=ring.y+ring.height/2;
    await page.mouse.move(cx+62,cy);await page.mouse.down();await page.mouse.move(cx,cy-62,{steps:8});
    await expect.poll(async()=>Number(await fields.getByRole('spinbutton',{name:'rotation',exact:true}).inputValue())).toBeCloseTo(90,1);
    await page.mouse.up();
    await expect.poll(async()=>Number(await fields.getByRole('spinbutton',{name:'rotation',exact:true}).inputValue())).toBeCloseTo(90,1);
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await page.getByRole('button',{name:'Scale (X)',exact:true}).click();
    const box=(await page.locator('.gizmo-x .scale-handle').boundingBox())!;
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
    await page.mouse.move(box.x+box.width/2+34,box.y+box.height/2,{steps:5});await page.mouse.up();
    await expect.poll(async()=>Number(await fields.getByRole('spinbutton',{name:'scaleX',exact:true}).inputValue())).toBeCloseTo(1.5,1);
    await expect(fields.getByRole('spinbutton',{name:'scaleY',exact:true})).toHaveValue('1');
    await page.screenshot({path:'work/ui-0.28.20-scale.png'});
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    const uniform=(await page.locator('.gizmo-uniform .scale-handle').boundingBox())!;
    await page.mouse.move(uniform.x+uniform.width/2,uniform.y+uniform.height/2);await page.mouse.down();
    await page.mouse.move(uniform.x+uniform.width/2+17,uniform.y+uniform.height/2-17,{steps:5});
    await expect.poll(async()=>Number(await fields.getByRole('spinbutton',{name:'scaleX',exact:true}).inputValue())).toBeCloseTo(1.5,1);
    await expect.poll(async()=>Number(await fields.getByRole('spinbutton',{name:'scaleY',exact:true}).inputValue())).toBeCloseTo(1.5,1);
    await page.keyboard.press('Escape');await page.mouse.up();
    await expect(fields.getByRole('spinbutton',{name:'scaleX',exact:true})).toHaveValue('1');
    await expect(fields.getByRole('spinbutton',{name:'scaleY',exact:true})).toHaveValue('1');
    await page.locator('.draw-order-row').getByRole('button',{name:'a',exact:true}).click();
    await page.getByRole('spinbutton',{name:'Slot opacity',exact:true}).fill('35');await page.keyboard.press('Tab');
    await expect(page.getByRole('slider',{name:'Slot opacity slider'})).toHaveValue('35');
    await page.getByRole('slider',{name:'Slot opacity slider'}).focus();await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('spinbutton',{name:'Slot opacity',exact:true})).toHaveValue('36');
    await page.getByRole('button',{name:'Switch Setup / Animate mode'}).click();
    await expect(page.locator('.stage-hud')).toHaveText('Animate');
    await page.getByRole('combobox',{name:'Slot image',exact:true}).selectOption('');
    await expect(page.locator('.attachment-span')).toContainText('Hidden');
    await page.screenshot({path:'work/ui-0.28.20-animate.png'});
    expect((await page.evaluate(()=>window.__boneworkDebug.state())).error).toBeNull();
  } finally {await app.close();}
});

test('constraint manager finds, opens and reorders constraints across types and saves order',async()=>{
  const file=writeHeroFixture(mkdtempSync(join(tmpdir(),'bonework-rig-manager-')));
  const raw=JSON.parse(readFileSync(file,'utf8'));
  // Four constraints: the list offers its search box from four on.
  raw.ik=[{name:'aim',bones:['body'],target:'root',mix:0,order:0},{name:'reach',bones:['body'],target:'root',mix:0,order:2}];
  raw.transform=[{name:'follow',bones:['body'],target:'root',rotateMix:0,translateMix:0,scaleMix:0,shearMix:0,order:1},
    {name:'copy',bones:['body'],target:'root',rotateMix:0,translateMix:0,scaleMix:0,shearMix:0,order:3}];
  writeFileSync(file,JSON.stringify(raw));
  const {app,page}=await launchApp([file]);
  try {
    const saved=join(file,'..','rig.bonework');
    await app.evaluate(({ipcMain},path)=>{ipcMain.removeHandler('dialog:save');ipcMain.handle('dialog:save',()=>path);},saved);
    await sidebarTab(page,'Rig');
    await page.getByRole('button',{name:'Move follow earlier',exact:true}).click();
    await expect(page.locator('.constraint-summary').first()).toContainText('follow');
    await page.getByRole('textbox',{name:'Find constraints'}).fill('aim');
    await expect(page.locator('.constraint-summary')).toHaveCount(1);
    await page.locator('.constraint-jump').click();
    await expect(page.locator('.constraint-jump')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('[data-constraint-name="aim"]')).toHaveAttribute('open','');
    await expect(page.locator('[data-constraint-name="follow"]')).toHaveCount(0);
    await page.getByRole('textbox',{name:'Find constraints'}).fill('');
    await page.screenshot({path:'work/ui-0.28.20-rig.png'});
    await page.getByRole('button',{name:'Save',exact:true}).click();
    await expect.poll(()=>existsSync(saved)).toBe(true);
    await expect.poll(()=>JSON.parse(readFileSync(saved,'utf8')).doc.extras.transform[0].order).toBe(0);
    expect(JSON.parse(readFileSync(saved,'utf8')).doc.extras.ik[0].order).toBe(1);
    expect((await page.evaluate(()=>window.__boneworkDebug.state())).error).toBeNull();
  } finally {await app.close();}
});
