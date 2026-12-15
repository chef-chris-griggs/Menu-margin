import {parseRecipeCsv,recipeCsvUnits,recipeCsvMaxBytes,recipeTemplateCsv} from './recipe-csv.mjs?v=2';
const byId=id=>document.getElementById(id);
const panel=byId('recipeCsvPanel'),file=byId('recipeCsvFile'),review=byId('recipeCsvReview'),rows=byId('recipeCsvRows'),summary=byId('recipeCsvSummary'),notice=byId('recipeCsvStatus'),load=byId('recipeCsvLoad');
const signedAccount=()=>document.body.classList.contains('mm-authenticated')&&!mmHydrating?mmUser?.id:null;
let account=null,recipe=null,epoch=0,selectors=[];
const clear=(keepFile=false)=>{
 epoch++;account=null;recipe=null;selectors=[];rows.replaceChildren();summary.textContent='';review.hidden=true;load.disabled=true;if(!keepFile)file.value='';notice.textContent='';
};
const formatGBP=new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'});
function draft(){
 if(!recipe||selectors.some(el=>!el.value))return null;
 return {...recipe,ingredients:recipe.ingredients.map(({unit,...line},i)=>({...line,qtyUnit:selectors[i].value,packUnit:selectors[i].value,priceEntered:true,priceLinkMode:'manual'}))};
}
function update(){
 const ready=draft();load.disabled=!ready;
 if(!ready){notice.textContent='Choose a unit on each row. Quantity used and pack quantity must use the same unit.';return;}
 const cost=ready.ingredients.reduce((sum,line)=>sum+mmIngredientCost(line).cost,0)/ready.yield;
 notice.textContent='Estimated ingredient cost: '+formatGBP.format(cost)+' per portion. Check all values before loading.';
}
function render(){
 summary.textContent=recipe.name+' · '+recipe.yield+' portions'+(recipe.sellingPrice>0?' · '+formatGBP.format(recipe.sellingPrice)+' selling price ex VAT per portion':' · no selling price entered');
 recipe.ingredients.forEach((line,i)=>{
  const item=document.createElement('li'),detail=document.createElement('div'),name=document.createElement('strong'),amount=document.createElement('p'),field=document.createElement('label'),select=document.createElement('select');
  name.textContent=line.name;
  amount.textContent='Uses '+line.qty+' from a pack of '+line.pack+' at '+formatGBP.format(line.price)+' per pack.';
  field.textContent='Unit for '+line.name+' (row '+(i+1)+')';
  select.append(new Option('Choose a unit',''),...recipeCsvUnits.map(unit=>new Option(unit,unit)));select.value=line.unit;
  select.addEventListener('change',update);field.append(select);detail.append(name,amount,field);item.append(detail);rows.append(item);selectors.push(select);
 });
 review.hidden=false;update();
}
file.addEventListener('change',async()=>{
 const picked=file.files?.[0],id=signedAccount();
 clear(Boolean(picked&&id));
 if(!picked||!id)return;
 account=id;const request=epoch;
 if(!/\.csv$/i.test(picked.name)||picked.size>recipeCsvMaxBytes){notice.textContent='Choose a .csv file under 128 KB, saved from the template.';return;}
 try{
  notice.textContent='Reading the spreadsheet…';
  const result=parseRecipeCsv(await picked.text());
  if(epoch!==request||id!==signedAccount()||!panel.open)return;
  recipe=result;render();
 }catch(error){
  if(epoch===request&&id===signedAccount())notice.textContent=error.message||'Could not read this CSV. Save a new copy from your spreadsheet.';
 }
});
load.addEventListener('click',()=>{
 const id=signedAccount(),value=draft();
 if(!id||account!==id||!value||!panel.open)return;
 if(!byId('calculatorDraftPanel').hidden||hasUnsavedChanges){
  notice.textContent='Finish or clear the dish already in progress before loading this spreadsheet.';return;
 }
 loadRecipe(value);hasUnsavedChanges=true;setActiveView('costing');updateRecipeHeader();mmSaveRecipeDraft();
 clear();panel.open=false;
 const editor=byId('recipeEditorStart');editor.focus({preventScroll:true});editor.scrollIntoView({block:'start'});
 showToast('Spreadsheet loaded as an unsaved recipe. Review it, then choose Save recipe.');
});
byId('recipeCsvCancel').addEventListener('click',()=>{clear();file.focus();});
panel.addEventListener('toggle',()=>{if(!panel.open)clear();});
new MutationObserver(()=>{if((account&&account!==signedAccount())||!signedAccount()){clear();panel.open=false;}}).observe(document.body,{attributes:true,attributeFilter:['class']});

byId('recipeCsvTemplate').addEventListener('click',async()=>{
 const id=signedAccount();
 if(!id||!mmRecipeReady())return;
 try{
  const dish=recipeData();
  const csv=recipeTemplateCsv({...dish,ingredients:dish.ingredients.filter(mmIngredientTouched)});
  const result=await mmDeliverFile(new Blob([csv],{type:'text/csv;charset=utf-8;'}),'recipe-template.csv','Editable recipe CSV');
  if(id===signedAccount())notice.textContent=result==='cancelled'?'Export cancelled.':'Editable recipe CSV ready. Check VAT and supplier links after import.';
 }catch(error){if(id===signedAccount())notice.textContent=error.message||'Check the ingredient details before exporting.';}
});
