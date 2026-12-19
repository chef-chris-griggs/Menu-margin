const $=id=>document.getElementById(id);

function setActiveView(name){
  const tabs=[...document.querySelectorAll('.nav-tab')];
  tabs.forEach(tab=>{const active=tab.dataset.view===name;tab.classList.toggle('active',active);tab.setAttribute('aria-selected',active?'true':'false')});
  document.body.dataset.activeView=name;
  $('view-costing').hidden=name!=='costing';
  $('view-recipes').hidden=name!=='recipes';
  $('view-pricebook').hidden=name!=='pricebook';
  $('view-invoices').hidden=name!=='invoices';
  $('view-menu').hidden=name!=='menu';
  $('costingLayout').hidden=name!=='costing';
  if(name==='pricebook')renderPriceBook();
  if(name==='recipes')refreshLibrary(currentRecipeId);
  window.scrollTo({top:0,behavior:'smooth'});
}
document.querySelectorAll('.nav-tab').forEach(tab=>tab.addEventListener('click',()=>setActiveView(tab.dataset.view)));

const money=n=>Number.isFinite(n)?n.toLocaleString('en-GB',{style:'currency',currency:'GBP'}):'—';
const mmCsvAmount=value=>Number(value).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:false});
const escapeCsv=s=>{
  const value=String(s??'');
  const formulaLike=/^[\t\r\n ]*[=+\-@]/.test(value)&&!/^\s*-?\d+(?:[.,]\d+)?$/.test(value);
  return '"'+(formulaLike?"'"+value:value).replace(/"/g,'""')+'"';
};
const LEGACY_KEY='menumargin-recipe';
let rowId=0;
let currentRecipeId=null;
let hasUnsavedChanges=false;
let toastTimer=null;
let recipesToastTimer=null;
let mmLoadingRecipe=false;

function updateRecipeHeader(){
  const name=$('recipeName').value.trim();
  $('recipeHeading').textContent=name||'New recipe';
  $('recipeStateCaption').textContent=hasUnsavedChanges?'Changes not saved':currentRecipeId?(mmCloudReady&&typeof mmReadPending==='function'&&!mmReadPending(mmUser?.id).some(item=>item.kind==='recipes'&&item.id===currentRecipeId)?'Saved to your account':'Saved on this device — waiting to sync'):'Not saved yet';
}

// Stored snapshots are authoritative for writes and backups. Resolved prices
// are a read-only view; opening/editing another dish must not acknowledge alerts.
function mmReadStoredLibrary(){
  if(!mmUser?.id)throw new Error('Sign in before changing saved recipes.');
  const value=mmReadUserCache(MM_LIBRARY_KEY,mmUser.id);
  if(!Array.isArray(value)||value.some(r=>!r||typeof r!=='object'||Array.isArray(r)||!r.id))throw new Error('Saved recipes could not be read. Keep your device data and try Refresh & sync.');
  return value;
}
function readLibrary(){
  if(!mmUser)return [];
  try{
    const index=mmBuildPriceIndex(readPriceBook());
    return mmReadStoredLibrary().map(recipe=>mmResolveRecipePrices(recipe,index));
  }catch(e){return []}
}
function writeLibrary(items){
  mmWriteUserCache(MM_LIBRARY_KEY,items,mmUser?.id);
}
function recipeData(){
  return {id:currentRecipeId,name:$('recipeName').value.trim()||'Untitled recipe',yield:$('yield').value===''?'':Number($('yield').value),sellingPrice:Number($('sellingPrice').value)||0,targetGp:$('targetGp').value===''?'':Number($('targetGp').value),ingredients:rows(),updatedAt:new Date().toISOString()};
}
function refreshLibrary(selectedId=currentRecipeId){
  const select=$('recipeSelect'),cards=$('recipeCards'),empty=$('recipeEmpty'),items=readLibrary().sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  select.innerHTML='';
  if(!items.length){
    const option=document.createElement('option');option.value='';option.textContent='No saved recipes yet';select.appendChild(option);
  }else{
    const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose a saved recipe…';select.appendChild(placeholder);
    items.forEach(item=>{
      const option=document.createElement('option');option.value=item.id;option.textContent=item.name||'Untitled recipe';select.appendChild(option);
    });
  }
  if(selectedId&&items.some(r=>r.id===selectedId))select.value=selectedId;
  empty.hidden=items.length>0;cards.hidden=items.length===0;cards.replaceChildren();
  items.forEach(item=>{
    const card=document.createElement('article');card.className='recipe-card';
    const info=document.createElement('div'),title=document.createElement('h2'),meta=document.createElement('div');
    title.textContent=item.name||'Untitled recipe';meta.className='recipe-card-meta';
    const ingredientCount=(item.ingredients||[]).filter(row=>String(row.name||'').trim()).length;
    meta.textContent=`${Number(item.yield)||1} portions · ${ingredientCount} ingredient${ingredientCount===1?'':'s'} · Updated ${new Date(item.updatedAt||Date.now()).toLocaleDateString('en-GB')}`;
    info.append(title,meta);
    const actions=document.createElement('div');actions.className='recipe-card-actions';
    const open=document.createElement('button');open.type='button';open.textContent='Open';open.addEventListener('click',()=>openRecipeById(item.id));
    const rename=document.createElement('button');rename.type='button';rename.className='secondary';rename.textContent='Rename';rename.addEventListener('click',()=>renameRecipeById(item.id));
    const remove=document.createElement('button');remove.type='button';remove.className='danger';remove.textContent='×';remove.setAttribute('aria-label',`Delete ${item.name||'recipe'}`);remove.addEventListener('click',()=>deleteRecipeById(item.id));
    actions.append(open,rename,remove);card.append(info,actions);cards.appendChild(card);
  });
  updateLibraryButtons();
}
function updateLibraryButtons(){
  const chosen=$('recipeSelect').value;
  ['openRecipe','renameRecipe','deleteRecipe'].forEach(id=>$(id).disabled=!chosen);
  $('openRecipe').style.opacity=chosen?'1':'.55';
  $('renameRecipe').style.opacity=chosen?'1':'.55';
  $('deleteRecipe').style.opacity=chosen?'1':'.55';
}
function showToast(message){const toast=$('toast');toast.textContent=message;toast.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{toast.hidden=true;},5500)}
function showRecipesToast(message){const toast=$('recipesToast');toast.textContent=message;clearTimeout(recipesToastTimer);recipesToastTimer=setTimeout(()=>{toast.textContent='';},7000)}
async function downloadAccountBackup(){
  if(!mmUser){showRecipesToast('Sign in before downloading your account backup.');return;}
  let recipes;
  try{recipes=mmReadStoredLibrary();}catch(error){showRecipesToast('Could not read the saved recipes for backup. Your data has not changed. '+error.message);return;}
  const draft=hasUnsavedChanges?recipeData():null;
  const draftHasContent=draft&&(draft.name!=='Untitled recipe'||draft.ingredients.some(mmIngredientTouched));
  if(draftHasContent){draft.id=currentRecipeId||mmNewUuid();const index=recipes.findIndex(item=>item.id===draft.id);if(index>=0)recipes[index]=draft;else recipes.push(draft);}
  const backup={format:'menumargin-account-backup',schemaVersion:1,exportedAt:new Date().toISOString(),recipes,priceBook:readPriceBook()};
  const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json'});
  const filename=`menumargin-backup-${new Date().toISOString().slice(0,10)}.json`;
  const delivery=await mmDeliverFile(blob,filename,'Mise en Price account backup');
  if(delivery==='cancelled')return;
  const action=delivery==='shared'?'ready to save or share':'downloaded';
  showRecipesToast(`Backup ${action} with ${backup.recipes.length} recipe${backup.recipes.length===1?'':'s'} and ${backup.priceBook.length} supplier price${backup.priceBook.length===1?'':'s'}${draftHasContent?'; your unsaved recipe changes were included':''}.`);
}
function mmBackupUuid(value){return typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)?value:mmNewUuid()}
function mmBackupRecipe(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  if(!Array.isArray(value.ingredients)||value.ingredients.length>1000)return null;
  const ingredients=Array.isArray(value.ingredients)?value.ingredients.slice(0,1000).map(item=>({
    name:String(item?.name||'').slice(0,300),qty:Math.max(0,Number(item?.qty)||0),qtyUnit:['g','kg','ml','l','each'].includes(item?.qtyUnit)?item.qtyUnit:'g',
    pack:Math.max(0,Number(item?.pack)||0),packUnit:['g','kg','ml','l','each'].includes(item?.packUnit)?item.packUnit:'g',
    price:Math.max(0,Number(item?.price)||0),priceEntered:item?.priceEntered===true||(item?.priceEntered==null&&item?.price!==undefined&&item?.price!==null&&item?.price!==''),
    priceBookId:typeof item?.priceBookId==='string'?item.priceBookId.slice(0,150):null,
    priceLinkMode:['auto','linked','manual'].includes(item?.priceLinkMode)?item.priceLinkMode:'auto',
    priceBasis:['ex_vat','inc_vat'].includes(item?.priceBasis)?item.priceBasis:'unknown',
    priceBookUpdatedAt:typeof item?.priceBookUpdatedAt==='string'?item.priceBookUpdatedAt.slice(0,100):null
  })):[];
  return {id:mmBackupUuid(value.id),name:String(value.name||'Untitled recipe').slice(0,300),yield:Math.max(1,Math.floor(Number(value.yield)||1)),sellingPrice:Math.max(0,Number(value.sellingPrice)||0),targetGp:Math.min(99.9,Math.max(1,Number(value.targetGp)||70)),ingredients,updatedAt:new Date(Date.parse(value.updatedAt)||Date.now()).toISOString()};
}
function mmStableJson(value){
  if(Array.isArray(value))return '['+value.map(mmStableJson).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+mmStableJson(value[key])).join(',')+'}';
  return JSON.stringify(value);
}
function mmBackupPrice(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const unit=['g','kg','ml','l','each'].includes(value.unitPackUnit)?value.unitPackUnit:['g','kg','ml','l','each'].includes(value.sourceUnit)?value.sourceUnit:null;
  const price=Number(value.price),packBase=Number(value.packBase),caseCount=Math.floor(Number(value.caseCount)||1),unitPackSize=Number(value.unitPackSize)||Number(value.sourcePackSize)||0;
  const name=String(value.name||'').trim(),supplier=String(value.supplier||'').trim();
  if(!name||!supplier||!unit||!Number.isFinite(price)||price<0||!Number.isFinite(packBase)||packBase<=0||!Number.isFinite(unitPackSize)||unitPackSize<=0)return null;
  const priceHistory=(Array.isArray(value.priceHistory)?value.priceHistory:[]).filter(row=>row&&typeof row==='object'&&row.price!==null&&Number.isFinite(Number(row.price))&&Number(row.price)>=0).map(row=>({...row,price:Number(row.price)}));
  return {id:mmBackupUuid(value.id),name:name.slice(0,300),supplier:supplier.slice(0,200),code:String(value.code||'').slice(0,120),packBase,baseUnit:['g','kg'].includes(value.baseUnit)?'g':['ml','l'].includes(value.baseUnit)?'ml':'each',price,priceBasis:['ex_vat','inc_vat'].includes(value.priceBasis)?value.priceBasis:'unknown',priceHistory,priceSource:value.priceSource&&typeof value.priceSource==='object'?{...value.priceSource}:null,sourcePackSize:Math.max(0,Number(value.sourcePackSize)||packBase),sourceUnit:unit,caseCount:Math.max(1,caseCount),unitPackSize,unitPackUnit:unit,updatedAt:new Date(Date.parse(value.updatedAt)||Date.now()).toISOString()};
}
function mmBackupRecordKey(item){
  const normalize=value=>String(value||'').normalize('NFKC').trim().toLocaleLowerCase('en-GB').replace(/\s+/g,' ');
  const supplier=normalize(item.supplier),code=normalize(item.code);
  return supplier+'|'+(code?'code:'+code:'name:'+normalize(item.name));
}
async function restoreAccountBackup(file){
  if(!mmUser){showRecipesToast('Sign in before restoring an account backup.');return;}
  if(!file)return;
  const userId=mmUser.id;
  if(file.size>25*1024*1024){showRecipesToast('This backup is larger than 25 MB and cannot be opened here.');return;}
  let backup;
  try{backup=JSON.parse(await file.text())}catch{showRecipesToast('That file is not valid JSON. Choose a Mise en Price backup file.');return;}
  if(backup?.format!=='menumargin-account-backup'||backup?.schemaVersion!==1||!Array.isArray(backup.recipes)||!Array.isArray(backup.priceBook)){
    showRecipesToast('This is not a supported Mise en Price backup. Your current data has not changed.');return;
  }
  if(mmUser?.id!==userId){showRecipesToast('The signed-in account changed. Choose the backup again in the intended account.');return;}
  const incomingRecipes=backup.recipes.map(mmBackupRecipe).filter(Boolean),incomingPrices=backup.priceBook.map(mmBackupPrice).filter(Boolean);
  const skippedRecipes=backup.recipes.length-incomingRecipes.length,skippedPrices=backup.priceBook.length-incomingPrices.length;
  let currentRecipes;
  try{currentRecipes=mmReadStoredLibrary();}catch(error){showRecipesToast('Could not read your saved recipes. The backup has not been merged. '+error.message);return;}
  const currentPrices=readPriceBook();
  const accepted=confirm(`Merge ${incomingRecipes.length} recipe${incomingRecipes.length===1?'':'s'} and ${incomingPrices.length} supplier price${incomingPrices.length===1?'':'s'} from this backup into the signed-in account? Current recipes and prices are kept; conflicting recipe versions are added as copies, and matching supplier items keep their current price.${skippedRecipes||skippedPrices?` Invalid rows will be skipped (${skippedRecipes} recipe${skippedRecipes===1?'':'s'}, ${skippedPrices} price${skippedPrices===1?'':'s'}).`:''}`);
  if(!accepted)return;
  if(mmUser?.id!==userId){showRecipesToast('The signed-in account changed. The backup has not been merged.');return;}
  let recipeCopies=0,priceCopies=0,priceMatches=0;
  const recipes=[...currentRecipes],recipeById=new Map(recipes.map(item=>[item.id,item]));
  const prices=[...currentPrices],priceByProduct=new Map(prices.map(item=>[mmBackupRecordKey(item),item])),priceById=new Map(prices.map(item=>[item.id,item])),restoredPriceIds=new Map();
  for(const incoming of incomingPrices){
    const productKey=mmBackupRecordKey(incoming),sameProduct=priceByProduct.get(productKey),sameId=priceById.get(incoming.id);
    const sourceId=incoming.id;
    if(sameProduct){restoredPriceIds.set(sourceId,sameProduct.id);priceMatches++;continue;}
    if(sameId){incoming.id=mmNewUuid();priceCopies++;}
    restoredPriceIds.set(sourceId,incoming.id);
    prices.push(incoming);priceById.set(incoming.id,incoming);priceByProduct.set(productKey,incoming);
  }
  for(const incoming of incomingRecipes){
    incoming.ingredients=incoming.ingredients.map(row=>{
      if(!row.priceBookId)return row;
      const target=restoredPriceIds.get(row.priceBookId);
      return target?{...row,priceBookId:target}:{...row,priceBookId:null,priceLinkMode:'manual'};
    });
    const existing=recipeById.get(incoming.id);
    if(!existing){recipes.push(incoming);recipeById.set(incoming.id,incoming);continue;}
    if(mmStableJson(existing)===mmStableJson(incoming))continue;
    const copy={...incoming,id:mmNewUuid(),name:(incoming.name||'Untitled recipe')+' (restored copy)',updatedAt:new Date().toISOString()};
    recipes.push(copy);recipeById.set(copy.id,copy);recipeCopies++;
  }
  const recipeCount=recipes.length-currentRecipes.length,priceCount=prices.length-currentPrices.length;
  try{
    if(priceCount)writePriceBook(prices);
    // A price-book merge can pin legacy supplier IDs. Read those fresh stored
    // records after that step, then append only the imported additions.
    if(recipeCount)writeLibrary([...mmReadStoredLibrary(),...recipes.slice(currentRecipes.length)]);
  }catch(error){
    refreshLibrary(currentRecipeId);renderPriceBook();
    showRecipesToast('The backup could not be fully saved. Some rows may already be on this device; check Recipes and Prices before retrying.');
    console.error('Mise en Price backup restore failed:',error);return;
  }
  refreshLibrary(currentRecipeId);renderPriceBook();
  if(mmCloudReady)await mmSyncCloud().catch(error=>console.warn('Backup data will sync when connected:',error));
  showRecipesToast(`Restored ${recipeCount} recipe${recipeCount===1?'':'s'} and ${priceCount} supplier price${priceCount===1?'':'s'}${recipeCopies?`; ${recipeCopies} conflicting recipe version${recipeCopies===1?' was':'s were'} kept as copies`:''}${priceMatches?`; ${priceMatches} existing supplier item${priceMatches===1?' was':'s were'} kept unchanged`:''}${skippedRecipes+skippedPrices?`; ${skippedRecipes+skippedPrices} invalid row${skippedRecipes+skippedPrices===1?' was':'s were'} skipped`:''}.`);
}
$('exportBackup').addEventListener('click',downloadAccountBackup);
$('importBackup').addEventListener('click',()=>$('backupFile').click());
$('backupFile').addEventListener('change',async event=>{
  const input=event.currentTarget,file=input.files?.[0];
  try{await restoreAccountBackup(file)}finally{input.value='';}
});
function addRow(data={name:'',qty:100,pack:1000,price:0}){
  const tr=document.createElement('tr');tr.dataset.id=++rowId;
  tr.innerHTML=`<td><input class="ingredient" aria-label="Ingredient name" placeholder="e.g. Chicken breast" autocomplete="off"><div class="ingredient-price-link" hidden><span class="price-link-status" role="status"></span><select class="price-link-choice" aria-label="Supplier price for this ingredient" hidden></select><select class="ingredient-vat-basis" aria-label="VAT basis of ingredient price"><option value="unknown">VAT basis not confirmed</option><option value="ex_vat">Price excluding VAT</option><option value="inc_vat">Price including VAT</option></select><button type="button" class="text-button price-link-toggle">Use own price</button></div></td>
  <td><input class="qty" aria-label="Quantity used" type="number" inputmode="decimal" min="0" step="any"></td>
  <td><select class="qty-unit" aria-label="Quantity unit"><option value="g">g</option><option value="kg">kg</option><option value="ml">ml</option><option value="l">litre</option><option value="each">each</option></select></td>
  <td><input class="pack" aria-label="Pack size" type="number" inputmode="decimal" min="0" step="any"></td>
  <td><select class="pack-unit" aria-label="Pack unit"><option value="g">g</option><option value="kg">kg</option><option value="ml">ml</option><option value="l">litre</option><option value="each">each</option></select></td>
  <td><input class="price" aria-label="Pack price in pounds" type="number" inputmode="decimal" min="0" step="0.01"></td>
  <td class="cost-cell">£0.00</td><td><button type="button" class="danger remove-row" aria-label="Remove ingredient" title="Remove ingredient">×</button></td>`;
  tr.querySelector('.ingredient').value=data.name??'';
  tr.querySelector('.qty').value=data.qty??'';
  tr.querySelector('.qty-unit').value=data.qtyUnit||'g';
  tr.querySelector('.pack').value=data.pack??'';
  tr.querySelector('.pack-unit').value=data.packUnit||'g';
  tr.querySelector('.price').value=data.priceEntered===false?'':data.price??'';
  tr.dataset.priceBookId=data.priceBookId||'';tr.dataset.priceLinkMode=data.priceLinkMode||'auto';
  tr.dataset.priceBasis=data.priceBasis||'unknown';tr.dataset.priceBookUpdatedAt=data.priceBookUpdatedAt||'';
  tr.querySelector('.ingredient-vat-basis').addEventListener('change',event=>{tr.dataset.priceBasis=event.target.value;hasUnsavedChanges=true;calculate();updateRecipeHeader();});
  tr.querySelector('.price-link-toggle').addEventListener('click',()=>{
   tr.dataset.priceLinkMode=tr.dataset.priceLinkMode==='manual'?'auto':'manual';
   if(tr.dataset.priceLinkMode==='manual')tr.dataset.priceBookId='';
   hasUnsavedChanges=true;calculate();updateRecipeHeader();
  });
  tr.querySelector('.price-link-choice').addEventListener('change',event=>{
   tr.dataset.priceBookId=event.target.value;tr.dataset.priceLinkMode='auto';hasUnsavedChanges=true;calculate();updateRecipeHeader();
  });
  tr.querySelectorAll('input,select:not(.price-link-choice):not(.ingredient-vat-basis)').forEach(el=>el.addEventListener('input',()=>{hasUnsavedChanges=true;calculate();updateRecipeHeader()}));
  tr.querySelectorAll('select:not(.price-link-choice):not(.ingredient-vat-basis)').forEach(el=>el.addEventListener('change',()=>{hasUnsavedChanges=true;calculate();updateRecipeHeader()}));
  tr.querySelector('.remove-row').addEventListener('click',()=>{tr.remove();hasUnsavedChanges=true;calculate();updateRecipeHeader()});
  $('ingredients').appendChild(tr);if(!mmLoadingRecipe)calculate();
}
function mmIngredientRowData(tr){return {
    name:tr.querySelector('.ingredient').value.trim(),
    qty:Number(tr.querySelector('.qty').value)||0,
    qtyUnit:tr.querySelector('.qty-unit').value,
    pack:Number(tr.querySelector('.pack').value)||0,
    packUnit:tr.querySelector('.pack-unit').value,
    price:Number(tr.querySelector('.price').value)||0,
    priceEntered:tr.querySelector('.price').value.trim()!=='',
    priceBookId:tr.dataset.priceBookId||null,priceLinkMode:tr.dataset.priceLinkMode||'auto',
    priceBasis:tr.dataset.priceBasis||'unknown',priceBookUpdatedAt:tr.dataset.priceBookUpdatedAt||null
  };
}
function mmRenderIngredientPricing(tr,index){
 const result=mmResolveIngredientPrice(mmIngredientRowData(tr),index),data=result.ingredient;
 if(result.status==='linked'){
  tr.querySelector('.pack').value=data.pack;tr.querySelector('.pack-unit').value=data.packUnit;tr.querySelector('.price').value=data.price;
  tr.dataset.priceBookId=data.priceBookId;tr.dataset.priceLinkMode='linked';tr.dataset.priceBasis=data.priceBasis;tr.dataset.priceBookUpdatedAt=data.priceBookUpdatedAt||'';
 }
 const basis=tr.querySelector('.ingredient-vat-basis');basis.value=tr.dataset.priceBasis||'unknown';basis.disabled=result.status==='linked';
 const linked=result.status==='linked';tr.querySelector('.pack').readOnly=linked;tr.querySelector('.price').readOnly=linked;tr.querySelector('.pack-unit').disabled=linked;
 const box=tr.querySelector('.ingredient-price-link');box.hidden=!String(data.name||'').trim();box.dataset.state=result.status;
 tr.querySelector('.price-link-status').textContent=data.priceLinkMode==='manual'&&data.priceEntered===false?'Price missing — enter the pack size and pack price below.':result.message;
 const toggle=tr.querySelector('.price-link-toggle');toggle.textContent=data.priceLinkMode==='manual'?'Use price book':'Use own price';toggle.hidden=!linked&&!data.priceBookId&&data.priceLinkMode!=='manual';
 const select=tr.querySelector('.price-link-choice');select.replaceChildren();select.hidden=result.candidates.length<2;
 if(!select.hidden){
  const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose the supplier item';select.appendChild(placeholder);
  for(const item of result.candidates){const option=document.createElement('option');option.value=item.id;option.textContent=(item.supplier||'Supplier')+(item.code?' · '+item.code:'')+' · '+money(Number(item.price));select.appendChild(option);}
  select.value=data.priceBookId||'';
 }
 return data;
}
function rows(priceIndex){
 const index=priceIndex?.isPriceIndex?priceIndex:mmBuildPriceIndex(readPriceBook());
 return [...$('ingredients').querySelectorAll('tr')].map(tr=>mmRenderIngredientPricing(tr,index));
}
function mmRefreshRecipePrices(){
 if(!mmUser||!$('ingredients'))return;
 const dirty=hasUnsavedChanges;calculate();hasUnsavedChanges=dirty;updateRecipeHeader();
 if(dirty&&typeof mmSaveRecipeDraftSoon==='function')mmSaveRecipeDraftSoon();
}
function mmPreserveRecipePriceLinks(){
 if(!mmUser)return;
 const stored=mmReadUserCache(MM_LIBRARY_KEY,mmUser.id),index=mmBuildPriceIndex(readPriceBook());
 if(!Array.isArray(stored))return;
 let changed=false;const stamp=new Date().toISOString();
 const linked=stored.map(recipe=>{
  let recipeChanged=false;
  const ingredients=(recipe.ingredients||[]).map(row=>{
   if(row.priceBookId||row.priceLinkMode==='manual')return row;
   const match=mmResolveIngredientPrice(row,index);if(match.status!=='linked')return row;
   recipeChanged=true;return {...row,priceBookId:match.ingredient.priceBookId,priceLinkMode:'linked'};
  });
  if(!recipeChanged)return recipe;changed=true;return {...recipe,ingredients,updatedAt:stamp};
 });
 // Bind legacy identities before changing the price book. Keep their original
 // saved numbers as a fallback; never write the editor's unsaved quantities.
 if(changed)mmWriteUserCache(MM_LIBRARY_KEY,linked,mmUser.id);
}
function mmUnitKind(u){return u==='kg'||u==='g'?'mass':u==='l'||u==='ml'?'volume':'count'}
function mmToBase(value,unit){const factor={g:1,kg:1000,ml:1,l:1000,each:1};return Number(value||0)*(factor[unit]||1)}
function mmIngredientTouched(r){return Boolean(String(r.name||'').trim()||Number(r.qty)!==0||Number(r.pack)!==0||r.priceEntered===true||Number(r.price)!==0)}
function mmIngredientCost(r){
  const qty=Number(r.qty)||0,pack=Number(r.pack)||0,price=Number(r.price)||0;
  const invalid=[qty,pack,price].some(value=>!Number.isFinite(value)||value<0);
  const incompatible=qty>0&&pack>0&&mmUnitKind(r.qtyUnit||'g')!==mmUnitKind(r.packUnit||'g');
  const complete=Boolean(!invalid&&String(r.name||'').trim()&&qty>0&&pack>0&&r.priceEntered!==false);
  const cost=complete&&!incompatible?(mmToBase(qty,r.qtyUnit||'g')/mmToBase(pack,r.packUnit||'g'))*price:0;
  return {cost,incompatible,complete,invalid};
}

// Compare unrounded GP in the editor, supplier alerts and recipe review.
function mmBelowTarget(gp,target){return target-gp>1e-9}
function mmMinimumPrice(portion,target){
 const pennies=portion*100000/(1000-Math.round(target*10));
 // Snap floating point noise at exact pennies. Never round the portion first.
 const nearest=Math.round(pennies);
 const exact=nearest>0&&Math.abs(pennies-nearest)<=Number.EPSILON*8*Math.max(1,pennies);
 return (exact?nearest:Math.ceil(pennies))/100;
}
function mmRecipeInputError(){
 const count=$('yield'),sale=$('sellingPrice'),goal=$('targetGp');
 const bad=field=>field.validity?.badInput;
 const tests=[
  [count,bad(count)||!Number.isSafeInteger(Number(count.value))||Number(count.value)<1,'Enter a whole number of portions above zero.'],
  [sale,bad(sale)||!Number.isFinite(Number(sale.value))||Number(sale.value)<0||sale.validity?.stepMismatch,'Enter a non-negative selling price in whole pennies or leave it blank.'],
  [goal,bad(goal)||!(Number(goal.value)>=1&&Number(goal.value)<=99.9)||goal.validity?.stepMismatch,'Enter a GP target from 1% to 99.9% in steps of 0.1%.']
 ];
 for(const [field,invalid] of tests)field.setAttribute('aria-invalid',String(Boolean(invalid)));
 return tests.find(([,invalid])=>invalid);
}
function mmRecipeReady(){
 const issue=mmRecipeInputError();
 if(!issue)return true;
 setActiveView('costing');calculate();issue[0].focus();showToast(issue[2]);return false;
}
function mmOutputWarnings(lines){
 const warnings=[];
 for(const {r,complete} of lines){
  const label=r.name||'Unnamed ingredient';
  if(complete&&r.priceBasis!=='ex_vat')warnings.push(label+(r.priceBasis==='inc_vat'?' includes VAT. No VAT deducted.':' has an unconfirmed VAT basis.'));
  if(r.priceLinkIssue)warnings.push(label+' (supplier price link) '+r.priceLinkIssue);
 }
 if(warnings.length)warnings.unshift('Provisional GP. Check ingredient prices before pricing this dish.');
 return warnings;
}

// Inputs are decimal strings. Work in pence and hundredths of a percentage point.
function mmMenuNet(gross,rate){
 const fixed=value=>{
  if(!/^\d+(?:\.\d{1,2})?$/.test(value)||value.length>16)return null;
  const [whole,part='']=value.split('.');
  return BigInt(whole)*100n+BigInt(part.padEnd(2,'0'));
 };
 const pennies=fixed(gross),basis=fixed(rate);
 if(!pennies||basis===null||basis>10000n||pennies>999999999999n)return null;
 const divisor=10000n+basis;
 const net=(pennies*10000n+divisor/2n)/divisor;
 return net>0n?String(net/100n)+'.'+String(net%100n).padStart(2,'0'):null;
}
function mmClearQuantityUndo(){
 const button=$('undoQuantity');
 if(button){button.hidden=true;button.onclick=null}
}
function calculate(){
 mmClearQuantityUndo();
 const list=rows();let total=0,mismatch=0,incomplete=0,invalid=0;
 list.forEach((r,i)=>{
  const result=mmIngredientCost(r),touched=mmIngredientTouched(r);
  if(result.incompatible)mismatch++;
  if(result.invalid)invalid++;
  if(touched&&!result.complete)incomplete++;
  total+=result.cost;
  const tr=$('ingredients').querySelectorAll('tr')[i];
  if(tr){
   const cc=tr.querySelector('.cost-cell');
   cc.textContent=result.incompatible?'Check units':result.invalid?'Check values':touched&&!result.complete?'Incomplete':money(result.cost);
   cc.style.color=result.incompatible||result.invalid||touched&&!result.complete?'#a63d40':'';
   tr.querySelectorAll('.qty,.pack,.price').forEach(el=>{const value=Number(el.value);const bad=el.value.trim()!==''&&(!Number.isFinite(value)||value<0);el.style.borderColor=bad?'#a63d40':'';el.setAttribute('aria-invalid',bad?'true':'false')});
   tr.querySelectorAll('.qty-unit,.pack-unit').forEach(el=>{el.style.borderColor=result.incompatible?'#a63d40':'';el.setAttribute('aria-invalid',result.incompatible?'true':'false')});
  }
 });
 const issue=mmRecipeInputError();
 const completeCosting=!issue&&list.some(mmIngredientTouched)&&!incomplete&&!invalid&&!mismatch;
 const portions=Number($('yield').value),portion=completeCosting?total/portions:null;
 const price=Number($('sellingPrice').value),gp=completeCosting&&price>0?price-portion:null;
 const gpp=gp!==null?(gp/price)*100:null,food=gp!==null?(portion/price)*100:null;
 const target=Number($('targetGp').value),targetPrice=completeCosting?mmMinimumPrice(portion,target):null;
 $('batchCost').textContent=money(total);$('batchDetail').textContent=issue?issue[2]:(completeCosting?'':'Partial cost — complete all ingredient prices. ')+`Across ${portions} portion${portions===1?'':'s'}`;$('portionCost').textContent=completeCosting?money(portion):'—';$('grossProfit').textContent=gp!==null?money(gp):'—';$('foodCostPct').textContent=food===null?'—':food.toFixed(1)+'%';$('gpPct').textContent=gpp===null?'—':gpp.toFixed(1)+'%';$('targetPrice').textContent=completeCosting?money(targetPrice):'—';$('useTarget').disabled=!completeCosting||!(targetPrice>0&&Number.isFinite(targetPrice));
 $('mobilePortion').textContent=completeCosting?money(portion):'—';$('mobileGp').textContent=gpp===null?'—':gpp.toFixed(1)+'%';
 const status=$('status');status.className='status';
 if(issue){status.classList.add("bad");status.textContent=issue[2]}
 else if(!list.some(r=>mmIngredientCost(r).complete)){status.textContent='Add ingredient names, quantities and pack prices to calculate a meaningful GP.'}
 else if(!completeCosting){status.textContent='Costing incomplete — finish every ingredient before calculating GP.'}
 else if(price<=0){status.textContent='Enter a selling price to see your GP.'}
 else if(gpp<0){status.classList.add('bad');status.textContent='Warning: your food cost is higher than your selling price.'}
 else if(mmBelowTarget(gpp,target)){status.classList.add('bad');status.textContent=`Below your ${target}% GP target by ${target-gpp<0.1?'less than 0.1':(target-gpp).toFixed(1)} percentage points.`}
 else{status.classList.add('good');status.textContent=`On or above your ${target}% GP target. Check labour, waste and overheads separately.`}
 const warnings=[];
 if(invalid)warnings.push(`${invalid} ingredient line${invalid===1?' contains':'s contain'} a negative or invalid quantity or price and is excluded from the total.`);
 if(incomplete)warnings.push(`${incomplete} incomplete ingredient line${incomplete===1?' is':'s are'} excluded from the total.`);
 if(mismatch)warnings.push(`${mismatch} ingredient line${mismatch===1?' has':'s have'} incompatible units and is excluded. Check the highlighted units.`);
 const entered=list.filter(row=>mmIngredientCost(row).complete),unknownVat=entered.filter(row=>!['ex_vat','inc_vat'].includes(row.priceBasis)).length,incVat=entered.filter(row=>row.priceBasis==='inc_vat').length;
 if(unknownVat)warnings.push(`${unknownVat} ingredient price${unknownVat===1?' has':'s have'} unconfirmed VAT. Costs use entered amounts; GP may not be comparable with your excluding-VAT selling price.`);
 if(incVat)warnings.push(`${incVat} ingredient price${incVat===1?' includes':'s include'} VAT. No VAT has been deducted; check the costing basis before using GP.`);
 const priceIssues=list.filter(r=>r.priceLinkIssue).length;if(priceIssues)warnings.push(`${priceIssues} ingredient price link${priceIssues===1?' needs':'s need'} checking; saved prices are shown.`);
 if(warnings.length){status.className='status bad';status.textContent=warnings.join(' ')+' '+status.textContent}
}

function loadRecipe(d){
  if(typeof mmCancelDraftTimer==='function')mmCancelDraftTimer();
  currentRecipeId=d.id||null;
  $('recipeName').value=d.name||'';$('yield').value=d.yield??1;$('sellingPrice').value=d.sellingPrice??0;$('targetGp').value=d.targetGp??70;
  $('ingredients').innerHTML='';mmLoadingRecipe=true;try{(d.ingredients||[]).forEach(addRow);if(!(d.ingredients||[]).length)addRow({name:'',qty:'',pack:'',price:''});}finally{mmLoadingRecipe=false;}
  hasUnsavedChanges=false;calculate();updateRecipeHeader();refreshLibrary(currentRecipeId);
}
async function saveCurrentRecipe(){
 if(!mmRecipeReady())return;
 if(!$('recipeName').value.trim()&&!rows().some(mmIngredientTouched)){
  setActiveView('costing');$('recipeName').focus();
  showToast('Enter a dish name or add an ingredient before saving.');return;
 }
  let savedOnDevice=false;
  try{
    const items=mmReadStoredLibrary();const data=recipeData();
    if(!currentRecipeId){data.id=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)})}
    const index=items.findIndex(r=>r.id===data.id);
    if(index>=0)items[index]=data;else items.push(data);
    writeLibrary(items);savedOnDevice=true;
    window.mmTrackFirstUse?.('first_recipe_saved', mmUser?.id);
    currentRecipeId=data.id;hasUnsavedChanges=false;refreshLibrary(currentRecipeId);updateRecipeHeader();mmClearRecipeDraft({activeOnly:true});
    if(!mmUser || !mmCloudReady) { showToast(`Saved “${data.name}” on this device. It will sync when you are online.`); if(mmUser)mmAuthMessage('Saved on this device. Cloud sync will resume when online.'); return; }
    mmAuthMessage('Saving recipe to your cloud account…');
    const res=await mmSyncCloud();
    if(res&&(res.conflicts||res.stale))return;
    if(res?.offline||(typeof mmReadPending==='function'&&mmReadPending(mmUser?.id).some(item=>item.kind==='recipes'&&item.id===data.id))){showToast(`Saved “${data.name}” on this device. Choose Refresh & sync when connected.`);updateRecipeHeader();return;}
    showToast(`Saved “${data.name}” to your cloud account.`);
    mmAuthMessage('Cloud sync working — recipe saved.');
  }catch(e){console.error('Mise en Price cloud recipe save failed:',e);showToast(savedOnDevice?`Recipe saved on this device, but cloud save failed: ${e.message}`:`Could not save this recipe. Keep this page open and download a backup. ${e.message}`);mmAuthMessage((savedOnDevice?'CLOUD SAVE ERROR: ':'DEVICE SAVE ERROR: ')+e.message);}
}
function maybeSaveChanges(){
  if(!hasUnsavedChanges)return true;
  return confirm('You have unsaved changes. Continue without saving them? Choose Cancel, then tap Save recipe to keep your changes.');
}
$('addIngredient').addEventListener('click',()=>{
  addRow({name:'',qty:'',pack:'',price:''});
  hasUnsavedChanges=true;
  updateRecipeHeader();
  mmSaveRecipeDraftSoon();
  const last=$('ingredients').lastElementChild;
  const input=last&&last.querySelector('.ingredient');
  if(input){input.focus({preventScroll:false});input.scrollIntoView({behavior:'smooth',block:'center'});}
  showToast('Ingredient added. Enter the name, amount used, pack size and pack price.');
});
// Pressing Enter moves through the fields in order, so recipe entry stays quick.
$('ingredients').addEventListener('keydown',event=>{
  if(event.key!=='Enter')return;
  const field=event.target;
  if(!field.matches('input'))return;
  event.preventDefault();
  const row=field.closest('tr');
  const fields=[...row.querySelectorAll('input')].filter(input=>!input.readOnly&&!input.disabled);
  const index=fields.indexOf(field);
  if(index>=0&&index<fields.length-1){fields[index+1].focus();}
  else if(index===fields.length-1){$('addIngredient').focus();showToast('Ingredient ready. Tap “Add next ingredient” to continue.');}
});
['yield','sellingPrice','targetGp','recipeName'].forEach(id=>$(id).addEventListener('input',()=>{hasUnsavedChanges=true;calculate();updateRecipeHeader()}));
$('useTarget').addEventListener('click',()=>{$('sellingPrice').value=(Number($('targetPrice').textContent.replace(/[£,]/g,''))||0).toFixed(2);hasUnsavedChanges=true;calculate();updateRecipeHeader();mmSaveRecipeDraftSoon();$('sellingPrice').focus()});
$('viewSummary').addEventListener('click',()=>{$('summary').scrollIntoView({behavior:'smooth',block:'start'})});
$('saveRecipe').addEventListener('click',saveCurrentRecipe);
function startNewRecipe(){
  if(hasUnsavedChanges){
    const continueNew=confirm('Start a new recipe? Any unsaved changes to the current recipe will be lost. Tap Cancel to save the current recipe first.');
    if(!continueNew)return;
    mmClearRecipeDraft({activeOnly:true});
  }
  currentRecipeId=null;
  $('recipeName').value='';
  $('yield').value=10;
  $('sellingPrice').value='0';
  $('targetGp').value=70;
  $('ingredients').innerHTML='';
  addRow({name:'',qty:'',pack:'',price:''});
  hasUnsavedChanges=false;
  refreshLibrary('');
  calculate();
  updateRecipeHeader();setActiveView('costing');$('recipeName').focus();
  showToast('New recipe started. Add ingredients, then tap Save recipe.');
}
$('newRecipe').addEventListener('click',startNewRecipe);
$('recipesNew').addEventListener('click',startNewRecipe);
$('recipeEmptyStart').addEventListener('click',startNewRecipe);
$('recipeSelect').addEventListener('change',updateLibraryButtons);
function openRecipeById(id){
  if(!id)return;
  if(!maybeSaveChanges())return;
  const item=readLibrary().find(r=>r.id===id);
  if(item){
    if(hasUnsavedChanges)mmClearRecipeDraft({activeOnly:true});
    loadRecipe(item);setActiveView('costing');showToast(`Opened “${item.name}”.`)}
}
function renameRecipeById(id){
  if(!id)return;
  try{
    const userId=mmUser?.id,items=mmReadStoredLibrary(),index=items.findIndex(r=>r.id===id),item=items[index];if(!item)return;
    const name=prompt('Enter a new name for this recipe:',item.name||'Untitled recipe');
    if(name===null)return;if(!name.trim()){alert('Please enter a recipe name.');return;}
    if(mmUser?.id!==userId){showToast('The signed-in account changed. The recipe was not renamed.');return;}
    items[index]={...item,name:name.trim(),updatedAt:new Date().toISOString()};
    writeLibrary(items);
    if(currentRecipeId===id){
      $('recipeName').value=name.trim();
      if(hasUnsavedChanges)mmSaveRecipeDraftSoon();
      updateRecipeHeader();
    }
    refreshLibrary(id);showToast(`Renamed recipe to “${name.trim()}”.`);
  }catch(e){showToast('Could not rename recipe. Browser storage may be unavailable. '+e.message)}
}
function deleteRecipeById(id){
  if(!id)return;
  try{
    const userId=mmUser?.id,items=mmReadStoredLibrary(),item=items.find(r=>r.id===id);if(!item)return;
    if(currentRecipeId===id&&!maybeSaveChanges())return;
    if(!confirm(`Delete “${item.name}” from your account and synced devices? Download a backup first if you may need it.`))return;
    if(mmUser?.id!==userId){showToast('The signed-in account changed. The recipe was not deleted.');return;}
    writeLibrary(items.filter(r=>r.id!==id));if(currentRecipeId===id){currentRecipeId=null;loadRecipe({name:'',yield:10,sellingPrice:0,targetGp:70,ingredients:[]});hasUnsavedChanges=false;mmClearRecipeDraft({activeOnly:true})}refreshLibrary();showToast(`Deleted “${item.name}” from your account.`);
  }catch(e){showToast('Could not delete recipe. '+e.message)}
}
$('openRecipe').addEventListener('click',()=>openRecipeById($('recipeSelect').value));
$('renameRecipe').addEventListener('click',()=>renameRecipeById($('recipeSelect').value));
$('deleteRecipe').addEventListener('click',()=>deleteRecipeById($('recipeSelect').value));
$('recipeName').addEventListener('input',updateRecipeHeader);
$('printBtn').addEventListener('click',()=>{
 if(!mmRecipeReady())return;
  try {
    calculate();
    const d = recipeData();
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[ch]));
    const moneyPrint = value => money(Number(value) || 0);
    const printLines = d.ingredients.filter(mmIngredientTouched).map(r=>({r,...mmIngredientCost(r)}));
    const total = printLines.reduce((sum, line) => sum + line.cost, 0);
    const printMismatchCount = printLines.filter(line=>line.incompatible).length;
    const printIncompleteCount = printLines.filter(line=>!line.complete).length;
    const printComplete=printLines.length>0&&printLines.every(line=>line.complete&&!line.incompatible&&!line.invalid);
    const portions = Math.max(1, Number(d.yield) || 1);
    const portionCost = total / portions;
    const sellPrice = Number(d.sellingPrice) || 0;
    const gpValue = sellPrice - portionCost;
    const gpPercent = printComplete&&sellPrice > 0 ? (gpValue / sellPrice) * 100 : null;
    const foodPercent = printComplete&&sellPrice > 0 ? (portionCost / sellPrice) * 100 : null;
    const target = Math.min(99.9, Math.max(1, Number(d.targetGp) || 70));
    const targetPrice = mmMinimumPrice(portionCost,target);
    const ingredientRows = printLines.map(line => {
      const r=line.r, costLabel=line.incompatible?'Check units':line.complete?moneyPrint(line.cost):'Incomplete';
      return `<tr><td>${escapeHtml(r.name || '—')}</td><td>${escapeHtml(r.qty)} ${escapeHtml(r.qtyUnit||'g')}</td><td>${escapeHtml(r.pack)} ${escapeHtml(r.packUnit||'g')}</td><td>${r.priceEntered===false?'Not priced':moneyPrint(r.price)}</td><td>${costLabel}</td></tr>`;
    }).join('');
    const printWarnings=mmOutputWarnings(printLines);
    if(printMismatchCount)printWarnings.push(`${printMismatchCount} ingredient line${printMismatchCount===1?' has':'s have'} incompatible units and was excluded from the total.`);
    if(printIncompleteCount)printWarnings.push(`${printIncompleteCount} incomplete ingredient line${printIncompleteCount===1?' was':'s were'} excluded from the total.`);
    const printHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(d.name)} — Recipe</title><style>
      *{box-sizing:border-box}body{font:14px Arial,sans-serif;color:#111;margin:24px;line-height:1.4}
      h1{font-size:24px;margin:0 0 6px}h2{font-size:17px;margin:22px 0 8px}
      .sub{color:#444;margin-bottom:18px}.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:14px 0 22px}
      .stat{border:1px solid #bbb;padding:10px;border-radius:5px}.label{font-size:11px;color:#444;text-transform:uppercase;letter-spacing:.04em}.value{font-size:18px;font-weight:bold;margin-top:4px}
      table{display:table!important;visibility:visible!important;width:100%;border-collapse:collapse;margin-top:8px}thead{display:table-header-group!important;visibility:visible!important}tbody{display:table-row-group!important;visibility:visible!important}tr{display:table-row!important;visibility:visible!important}th,td{display:table-cell!important;visibility:visible!important;text-align:left;border-bottom:1px solid #ccc;padding:8px 6px;vertical-align:top}th{background:#f1f1f1}
      .right{text-align:right}.note{font-size:11px;color:#555;margin-top:22px}.warning{font-size:12px;color:#8a2f31;background:#f9e8e7;padding:9px 10px;border-radius:5px;margin:12px 0}
      @media print{body{margin:12mm}.stat{break-inside:avoid}thead{display:table-header-group}tr{break-inside:avoid}}
    </style></head><body>
      <h1>${escapeHtml(d.name || 'Untitled recipe')}</h1>
      <div class="sub">Batch yield: ${escapeHtml(portions)} portions</div>
      <div class="stats">
        <div class="stat"><div class="label">Batch cost</div><div class="value">${moneyPrint(total)}</div></div>
        <div class="stat"><div class="label">Cost per portion</div><div class="value">${printComplete?moneyPrint(portionCost):'Incomplete'}</div></div>
        <div class="stat"><div class="label">Target selling price (${escapeHtml(target)}% GP)</div><div class="value">${printComplete?moneyPrint(targetPrice):'Incomplete'}</div></div>
      </div>
      <h2>Ingredients</h2>
      <table><thead><tr><th>Ingredient</th><th>Qty used</th><th>Pack size</th><th>Pack price</th><th>Ingredient cost</th></tr></thead><tbody>${ingredientRows || '<tr><td colspan="5">No ingredients added</td></tr>'}</tbody></table>
      ${printWarnings.length?`<div class="warning">${escapeHtml(printWarnings.join(' '))}</div>`:''}
      <h2>Costing summary</h2>
      <table><tbody>
        <tr><th>Batch cost</th><td class="right">${moneyPrint(total)}</td></tr>
        <tr><th>Cost per portion</th><td class="right">${printComplete?moneyPrint(portionCost):'Incomplete'}</td></tr>
        <tr><th>Selling price per portion</th><td class="right">${sellPrice > 0 ? moneyPrint(sellPrice) : 'Not set'}</td></tr>
        <tr><th>Gross profit per portion</th><td class="right">${!printComplete?'Incomplete':sellPrice > 0 ? moneyPrint(gpValue) : 'Not set'}</td></tr>
        <tr><th>Gross profit %</th><td class="right">${gpPercent === null ? 'Not set' : gpPercent.toFixed(1) + '%'}</td></tr>
        <tr><th>Food cost %</th><td class="right">${foodPercent === null ? 'Not set' : foodPercent.toFixed(1) + '%'}</td></tr>
      </tbody></table>
      <div class="note">Created with Mise en Price.</div>
    </body></html>`;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      alert('Safari blocked the print window. Allow pop-ups for this site and click Print / PDF again.');
      return;
    }
    printWindow.document.open();
    printWindow.document.write(printHtml);
    printWindow.document.close();
    // Wait for the standalone recipe page to render before opening print preview (especially Safari/iOS).
    setTimeout(() => { try { printWindow.focus(); printWindow.print(); } catch (error) { console.error('Print preview could not open:', error); } }, 700);
  } catch(error) {
    alert('Could not prepare this recipe for printing. Please refresh Mise en Price and try again.');
    console.error(error);
  }
});
// v0.7.1: export monetary CSV fields rounded to 2 decimal places.
$('exportCsv').addEventListener('click',async()=>{
 if(!mmRecipeReady())return;
 const d=recipeData();
 const exportLines=d.ingredients.filter(mmIngredientTouched).map(r=>({r,...mmIngredientCost(r)}));
 const total=exportLines.reduce((sum,line)=>sum+line.cost,0);
 const mismatchCount=exportLines.filter(line=>line.incompatible).length,incompleteCount=exportLines.filter(line=>!line.complete).length;
 const exportComplete=exportLines.length>0&&exportLines.every(line=>line.complete&&!line.incompatible&&!line.invalid);
 const portions=Math.max(1,Number(d.yield)||1);
 const costPerPortion=total/portions;
 const sellingPrice=Math.max(0,Number(d.sellingPrice)||0);
 const profitPerPortion=sellingPrice-costPerPortion;
 const batchRevenue=sellingPrice*portions;
 const batchProfit=batchRevenue-total;
 const actualGp=exportComplete&&sellingPrice>0?(profitPerPortion/sellingPrice)*100:'';
 const lines=[
  ['Recipe',d.name],
  ['Portions',portions],
  [],
  ['Ingredient','Quantity used','Pack size','Pack price (£)','Cost used (£)'],
  ...exportLines.map(line=>{const r=line.r;return [r.name,`${r.qty} ${r.qtyUnit||'g'}`,`${r.pack} ${r.packUnit||'g'}`,r.priceEntered===false?'':mmCsvAmount((Number(r.price)||0)),line.incompatible?'CHECK UNITS':line.complete?mmCsvAmount(line.cost):'INCOMPLETE']}),
  ...mmOutputWarnings(exportLines).map(message=>['Warning',message]),
  ...(mismatchCount?[[],['Warning',`${mismatchCount} ingredient line(s) use incompatible units and were excluded from totals.`]]:[]),
  ...(incompleteCount?[[],['Warning',`${incompleteCount} incomplete ingredient line(s) were excluded from totals.`]]:[]),
  [],
  ['Batch revenue (£)',sellingPrice>0?mmCsvAmount(batchRevenue):''],
  ['Total batch cost (£)',mmCsvAmount(total)],
  ['Batch profit (£)',exportComplete&&sellingPrice>0?mmCsvAmount(batchProfit):''],
  ['Cost per portion (£)',exportComplete?mmCsvAmount(costPerPortion):''],
  ['Selling price per portion (£)',sellingPrice>0?mmCsvAmount(sellingPrice):''],
  ['Profit per portion (£)',exportComplete&&sellingPrice>0?mmCsvAmount(profitPerPortion):''],
  ['Actual GP (%)',actualGp===''?'':Number(actualGp).toFixed(1)],
  ['Target GP (%)',d.targetGp]
 ];
 const csv=lines.map(row=>row.map(escapeCsv).join(',')).join('\r\n');const blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8;'});const filename=(d.name||'menumargin-recipe').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.csv';const delivery=await mmDeliverFile(blob,filename,`Recipe CSV — ${d.name||'Mise en Price'}`);if(delivery!=='cancelled')showToast(delivery==='shared'?'CSV ready to save or share.':'CSV downloaded.');
});
// Linked recipes resolve the account's current exact-name supplier price.

// Keep calculations local to the open dialog. Only explicit actions edit the draft.
function mmKitchenDialog(title){
 const dialog=document.createElement('dialog');
 dialog.id="mmKitchenDialog";
 dialog.setAttribute('aria-label',title);
 dialog.style.cssText='width:min(94vw,32rem);max-height:85dvh;box-sizing:border-box;border:0;border-radius:16px;padding:20px;color:#143f32;overflow:auto;overflow-wrap:anywhere';
 function add(tag,text,parent=dialog){
  const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 }
 const close=add('button','Close');close.type='button';close.onclick=()=>dialog.remove();
 add('h2',title);
 dialog.addEventListener('close',()=>dialog.remove(),{once:true});
 document.body.append(dialog);
 dialog.showModal();
 return {dialog,add};
}
$('gpOverview').onclick=()=>{
 const {add}=mmKitchenDialog('Saved dish margins');
 const index=mmBuildPriceIndex(readPriceBook());
 const all=readLibrary().map(d=>({...mmRecipeAttention(d,index),selling:Number(d.sellingPrice)}));
 const ranked=all.filter(d=>d.gp!==null&&d.targetGp!==null).sort((a,b)=>b.shortfall-a.shortfall||a.gp-b.gp);
 add('p','Largest GP shortfalls first. Based on current ingredient prices, excluding VAT. Enter monthly portions sold to estimate how far food gross profit falls short of target. Volumes clear when you close this view.');
 const total=add('p','');total.setAttribute('role','status');
 const gaps=new Map();
 for(const d of ranked){
  add('h3',d.name);
  add('p',money(d.portionCost)+' per portion · '+d.gp.toFixed(1)+'% GP · '+d.targetGp+'% target');
  if(d.shortfall>0){
   const label=add('label','Monthly portions sold for '+d.name);
   const units=add('input','',label);units.type='number';units.min='0';units.step='1';units.inputMode='numeric';
   const result=add('p','');
   units.oninput=()=>{
    const count=units.valueAsNumber;
    gaps.delete(d);
    if(Number.isSafeInteger(count)&&count>=0){
     const gap=d.selling*d.shortfall/100*count;
     gaps.set(d,gap);result.textContent=money(gap)+' below target this month';
    }else result.textContent=units.validity.valid?'':'Enter whole portions sold, zero or more.';
    total.textContent=gaps.size?'Monthly shortfall for '+gaps.size+' entered dishes: '+money([...gaps.values()].reduce((a,b)=>a+b,0)):'';
   };
  }
 }
 const skipped=all.length-ranked.length;
 if(skipped)add('p',skipped+' excluded. Check prices, VAT, quantities and targets in Needs attention.');
 if(!all.length)add('p','Save a recipe to compare margins.');
};
$('kitchenTools').onclick=()=>{
 const {add,dialog}=mmKitchenDialog('Recipe tools');
 const lines=[...$('ingredients').querySelectorAll('tr')].filter(tr=>tr.querySelector('.ingredient').value.trim());
 function field(label,value='',step='any'){
  const box=add('label',label);
  box.style.display='block';
  const input=add('input','',box);input.type='number';input.min='0';input.step=step;input.inputMode='decimal';input.value=value;
  return input;
 }
 function action(label,fn){
  const button=add('button',label);button.type='button';button.onclick=fn;
 }
 function change(input,value){
  input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));dialog.remove();
 }
 function adjust(fields,values,label){
  const before=fields.map(f=>f.value);
  const apply=amounts=>{fields.forEach((f,i)=>f.value=amounts[i]);fields[0].dispatchEvent(new Event('input',{bubbles:true}));};
  apply(values);dialog.remove();
  const undo=$('undoQuantity');undo.hidden=false;undo.textContent='Undo '+label;
  undo.onclick=()=>{if(fields.every(f=>f.isConnected))apply(before);mmClearQuantityUndo()};
  undo.focus();
 }
 const valid=(input,max=Infinity)=>input.value!==''&&input.validity.valid&&Number(input.value)<=max;
 add('h3','Scale quantities');
 const count=Number($('yield').value);
 add('p','Current portions: '+($('yield').value||'unset')+'. Pack sizes and selling price stay the same. Check fractional items before ordering.');
 const next=field('New portions','','1');
 const scale=add('p','');scale.setAttribute('role','status');
 action('Scale draft',()=>{
  const n=Number(next.value);
  const inputs=[...$('ingredients').querySelectorAll('.qty')];
  const amounts=inputs.map(i=>Number((Number(i.value)*n/count).toPrecision(12)));
  if(!Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(n)||n<1||!lines.length||inputs.length!==lines.length||amounts.some(v=>!Number.isFinite(v)||v<=0)){
   scale.textContent='Check both portion counts and complete or remove unfinished ingredient rows.';return;
  }
  adjust([$('yield'),...inputs],[n,...amounts],'scaling');
 });
 add('h3','Remove VAT from menu price');
 const gross=field('Menu price including VAT (£)','','0.01'),rate=field('VAT rate (%)','','0.01');
 const net=add('p','');net.setAttribute('role','status');
 function preview(){
  const amount=valid(gross)&&Number(gross.value)>0&&valid(rate,100)?mmMenuNet(gross.value,rate.value):null;
  net.textContent=Number(amount)>0?'Excluding VAT: £'+amount:'Enter a positive price and a VAT rate from 0 to 100, with up to two decimal places.';
  return amount;
 }
 gross.oninput=rate.oninput=preview;
 action('Use net selling price',()=>{const amount=preview();if(Number(amount)>0)change($('sellingPrice'),amount)});
 if(!lines.length){add('p','Add ingredients to estimate waste and compare suppliers.');return}
 add('h3','Waste and supplier prices');
 const select=add('select','');select.setAttribute('aria-label','Ingredient');
 lines.forEach((tr,i)=>add('option',tr.querySelector('.ingredient').value,select).value=i);
 const loss=field('Trimming and cooking loss (%)','0');
 const estimate=add('p','');estimate.setAttribute('role','status');
 add('p','Apply once to replace the usable quantity with the purchase quantity. This changes the draft cost. Save the recipe to keep it.');
 const applyLoss=add('button','Apply loss to draft');applyLoss.type='button';
 const query=add('input','',add('label','Compare another product by name'));
 query.type='search';query.placeholder='Search matching units';
 const offers=add('div','');
 function compare(){
  const r=mmIngredientRowData(lines[select.value]);
  const qty=r.qty/(1-Number(loss.value)/100);
  const ok=valid(loss)&&Number(loss.value)<100&&Number.isFinite(qty)&&qty>0;
  applyLoss.disabled=!ok||Number(loss.value)<=0;
  applyLoss.onclick=()=>adjust([lines[select.value].querySelector('.qty')],[Number(qty.toPrecision(12))],'loss adjustment');
  estimate.textContent=ok?'Buy '+Number(qty.toPrecision(8))+' '+r.qtyUnit+' for '+r.qty+' '+r.qtyUnit+' usable.':'Check quantity and loss below 100%.';
  offers.replaceChildren();
  const term=mmExactIngredientName(query.value),name=mmExactIngredientName(r.name);
  const prices=readPriceBook().filter(p=>(mmExactIngredientName(p.name)===name||(term&&mmExactIngredientName(p.name).includes(term)))&&['g','ml','each'].includes(p.baseUnit)&&mmUnitKind(p.baseUnit)===mmUnitKind(r.qtyUnit)&&p.priceBasis==='ex_vat'&&mmImpactNumber(p.price)&&Number(p.price)>=0&&Number(p.packBase)>0);
  add('p','Original and search matches excluding VAT, cheapest first. Check specifications before choosing a substitute.',offers);
  if(!prices.length)add('p','No comparable prices in your price book.',offers);
  const per=p=>p.price/p.packBase*(p.baseUnit==='each'?1:1000);
  for(const p of prices.sort((a,b)=>per(a)-per(b)))add('p',p.name+' · '+(p.supplier||'Supplier')+' · '+money(per(p))+' / '+({g:'kg',ml:'litre',each:'item'})[p.baseUnit],offers);
 }
 select.onchange=()=>{loss.value='0';query.value='';compare()};
 query.oninput=loss.oninput=compare;compare();
};

document.querySelectorAll('.dish-jumps [data-jump]').forEach(button=>{
 button.onclick=()=>{
  const heading=$(button.dataset.jump);
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start'});
 };
});
