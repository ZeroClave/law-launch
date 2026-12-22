const path = require('node:path');
const {launchPage} = require('./browser.cjs');
const os=require('node:os');

(async () => {
  const session = await launchPage({https:process.argv.includes('--https')});
  try {
    const context = await session.newContext({viewport:{width:1366,height:840}});
    const page = await context.newPage();
    page.on('console',msg=>{if (msg.type()==='error') console.log(msg.text())});
    page.on('pageerror',err=>console.error(err));
    const capture = async name => {
      const file=path.join(os.tmpdir(),'zc-'+name+'.png');
      await page.screenshot({path:file,fullPage:true});
      console.log(name, file);
    };
    await page.goto(session.entry);
    await capture('empty');
    await page.click('#sample');
    await page.click('#mask');
    await page.locator('#masked').waitFor({state:'visible',timeout:6000});
    await capture('sample');
    await page.setViewportSize({width:390, height:844});
    await capture('mobile');
  } finally { await session.close(); }
})().catch(err=>{console.error(err);process.exit(1)});
