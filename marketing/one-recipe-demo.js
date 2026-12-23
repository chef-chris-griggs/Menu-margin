'use strict';
const rows=document.getElementById('ingredientRows'),money=n=>'£'+n.toFixed(2);
const examples=[['Tomatoes','2','kg','5','kg','8.00'],['Onions','0.5','kg','5','kg','5.00'],['Vegetable stock','1','l','2','l','3.00']];
function addRow(data=['','','g','','kg','']){const row=document.createElement('div');row.className='demo-ingredient';const fields=[['Ingredient','text',data[0]],['Used','number',data[1]],['Unit','select',data[2]],['Pack size','number',data[3]],['Pack unit','select',data[4]],['Pack price (£)','number',data[5]]];fields.forEach(([label,type,value],index)=>{const wrapper=document.createElement('label');wrapper.textContent=label;let el;if(type==='select'){el=document.createElement('select');['g','kg','ml','l','each'].forEach(u=>{const option=document.createElement('option');option.value=u;option.textContent=u;el.append(option)})}else{el=document.createElement('input');el.type=type;if(type==='number'){el.inputMode='decimal';el.min=index===5?'0':'0.000001';el.step='any'}else el.maxLength=100}el.value=value;el.addEventListener('input',calculate);el.addEventListener('change',calculate);wrapper.append(el);row.append(wrapper)});const remove=document.createElement('button');remove.type='button';remove.className='demo-secondary demo-remove';remove.textContent='Remove';remove.setAttribute('aria-label','Remove ingredient');remove.addEventListener('click',()=>{row.remove();calculate()});row.append(remove);rows.append(row);calculate()}
function toBase(q,u){return q*({kg:1000,g:1,l:1000,ml:1,each:1}[u]||NaN)}
function family(u){return ['kg','g'].includes(u)?'weight':['l','ml'].includes(u)?'volume':'each'}
// The comparison belongs only to the standalone calculator. The saved draft
// and the copy button always use the original pack prices.
const startDish = document.getElementById('startDish');
const portionJump = document.getElementById('portionJump');
const comparison = document.getElementById('comparePack');
const comparisonItem = document.getElementById('compareIngredient');
const comparisonPrice = document.getElementById('comparePrice');
const comparisonResult = document.getElementById('compareImpact');
let selectedRow;

function refreshComparison(items, portion, portions, sell, error) {
  if (!comparison) return;
  portionJump.hidden = false;
  portionJump.textContent = error ? 'Check entries ↓' : money(portion) + ' per portion ↓';
  comparison.hidden = Boolean(error);
  comparisonResult.textContent = '';
  if (error) return;

  const selected = items.find(item => item.row === selectedRow) || items[0];
  if (selected.row !== selectedRow) {
    comparisonPrice.value = '';
    selectedRow = selected.row;
  }
  // Keep the selection attached to the ingredient when other rows are removed.
  if (comparisonItem.options.length !== items.length ||
      items.some((item, i) => comparisonItem.options[i].text !== item.label)) {
    comparisonItem.replaceChildren(...items.map(item => new Option(item.label)));
  }
  comparisonItem.selectedIndex = items.indexOf(selected);
  if (!comparisonPrice.validity.valid) {
    comparisonResult.textContent = 'Enter a pack price of £0 or more in whole pennies.';
    return;
  }
  if (comparisonPrice.value === '') return;
  const change = (comparisonPrice.valueAsNumber - selected.price) * selected.packs / portions;
  const revised = portion + change;
  const hundred = Math.abs(change) * 100;
  if (!Number.isFinite(hundred) || !Number.isFinite(revised)) {
    comparisonResult.textContent = 'Check the price and pack quantities.';
    return;
  }
  // Multiply first so a fraction of a penny per plate still counts.
  const difference = change === 0 ? 'No change' :
    (hundred < 0.005 ? 'Less than £0.01' : money(hundred)) + (change > 0 ? ' more' : ' less');
  comparisonResult.textContent = difference + ' across 100 portions. New cost per portion ' +
    money(revised) + (sell > 0 ? '. Food GP at the same selling price ' +
      ((sell - revised) / sell * 100).toFixed(1) + '%' : '') + '.';
}

if (comparison) {
  comparisonItem.addEventListener('change', () => {
    selectedRow = rows.children[comparisonItem.selectedIndex];
    comparisonPrice.value = '';
    calculate();
  });
  comparisonPrice.addEventListener('input', calculate);
}

function calculate(){
  const portionsField=document.getElementById('portions'),sellField=document.getElementById('sellPrice');
  const portions=Number(portionsField.value),sell=Number(sellField.value);
  const hasPrice=sell>0;
  let total=0,error='';
  const mark=(field,bad)=>field.setAttribute('aria-invalid',bad?'true':'false');
  const list=[...rows.children];
  const items=[];
  if(sellField.validity.badInput||!Number.isFinite(sell)||sell<0)error='Enter a valid selling price or leave it blank.';
  mark(portionsField,!Number.isSafeInteger(portions)||portions<1);
  mark(sellField,sellField.validity.badInput||!Number.isFinite(sell)||sell<0||sellField.validity.stepMismatch);
  if(!Number.isSafeInteger(portions)||portions<1)error='Enter a valid portion count.';
  if(sellField.validity.stepMismatch)error='Enter a valid selling price in whole pennies.';
  if(!list.length)error='Add at least one ingredient.';
  for(const row of list){
    const [name,used,unit,pack,packUnit,price]=[...row.querySelectorAll('input,select')].map(e=>e.value);
    const u=Number(used),p=Number(pack),c=Number(price);
    const inputs=row.querySelectorAll('input,select');
    const incompatible=family(unit)!==family(packUnit);
    const problems=[!name.trim(),!Number.isFinite(u)||u<=0,incompatible,!Number.isFinite(p)||p<=0,incompatible,!price.trim()||!Number.isFinite(c)||c<0];
    inputs.forEach((input,i)=>mark(input,problems[i]));
    if(!name.trim()||!Number.isFinite(u)||u<=0||!Number.isFinite(p)||p<=0||!price.trim()||!Number.isFinite(c)||c<0){
      error=error||'Complete each ingredient with positive quantities and a non-negative pack price.';continue;
    }
    if(family(unit)!==family(packUnit)){error=error||'Ingredient and pack units must match (weight, volume or each).';continue;}
    const packs = toBase(u,unit)/toBase(p,packUnit);
    total += packs*c;
    if (comparison) items.push({row, packs, price:c, label:name.trim()+' ('+money(c)+')'});
  }
  if(!Number.isFinite(total))error='Check your quantities and pack prices.';
  const portion=total/portions,gp=sell-portion;
  document.getElementById('demoError').textContent=error;
  document.getElementById('batchCost').textContent=error?'—':money(total);
  const portionResult=document.getElementById('portionCost');
  portionResult.textContent=error?'—':money(portion);
  portionResult.toggleAttribute('data-valid-cost',!error && Number.isFinite(portion));
  document.getElementById('gpValue').textContent=error||!hasPrice?'—':money(gp);
  document.getElementById('gpPercent').textContent=error||!hasPrice?'—':(gp/sell*100).toFixed(1)+'%';
  const foodCostPercent=document.getElementById('foodCostPercent');
  if(foodCostPercent)foodCostPercent.textContent=error||!hasPrice?'—':(portion/sell*100).toFixed(1)+'%';
  const priceHint=document.getElementById('demoPriceHint');
  if(priceHint)priceHint.hidden=Boolean(error)||hasPrice;
  refreshComparison(items, portion, portions, sell, error);
}
document.getElementById('addIngredient').addEventListener('click',()=>{
  addRow();
  const newRow=rows.lastElementChild;
  if(!newRow)return;
  newRow.classList.add('demo-new-ingredient');
  // The new ingredient sits ABOVE the button; keep it in view on iPhone.
  newRow.scrollIntoView({block:'center',behavior:'instant'});
  const nameInput=newRow.querySelector('input[type="text"]');
  if(nameInput){try{nameInput.focus({preventScroll:true})}catch{nameInput.focus()}}
  const status=document.getElementById('demoAddStatus');
  if(status)status.textContent='Ingredient added. Enter a name and pack details.';
});document.getElementById('demoForm').addEventListener('submit',e=>e.preventDefault());['portions','sellPrice'].forEach(id=>document.getElementById(id).addEventListener('input',calculate));
// The public calculator alone can opt into fixed local example data. Query
// values never supply ingredient text or numbers, and cannot reset a form.
const presetParam=new URLSearchParams(location.search).getAll('example');
const presetFields=['recipeName','portions','sellPrice'].map(id=>document.getElementById(id));
const presets=new Map([
  ['steak-pies',{
    statusId:'pieExampleStatus', fields:['Steak pies (example)','20','9.00'], ingredients:[
      ['Beef','4','kg','5','kg','45.00'],
      ['Pastry (batch)','1','each','1','each','9.00'],
      ['Onions (batch)','1','each','1','each','2.00'],
      ['Stock and ale (batch)','1','each','1','each','6.00'],
      ['Flour, oil and seasoning (batch)','1','each','1','each','1.00']
    ]
  }],

  ['burger',{
    statusId:'burgerExampleStatus', fields:['Cheeseburger (example)','1','9.50'], ingredients:[
      ['Burger patty','1','each','10','each','16.50'],
      ['Burger bun','1','each','12','each','6.60'],
      ['Cheese slice','1','each','20','each','6.00'],
      ['Burger sauce','15','g','1','kg','10.00'],
      ['Salad','20','g','1','kg','5.00'],
      ['Cooking oil','10','ml','1','l','5.00']
    ]
  }],
  ['rice-price-change',{
    statusId:'ricePriceExampleStatus', fields:['Chicken curry with rice (example)','1','8.00'], ingredients:[
      ['Rice','100','g','5','kg','10.00'],
      ['Prepared curry (excluding rice)','1','each','1','each','2.20']
    ]
  }],
  ['loaded-fries',{
    statusId:'loadedFriesExampleStatus', fields:['Loaded fries (example)','1','6.00'], ingredients:[
      ['Frozen fries','250','g','2.5','kg','5.00'],
      ['Cheddar','50','g','1','kg','8.00'],
      ['Sauce','40','ml','1','l','4.00'],
      ['Spring onion','10','g','100','g','1.00']
    ]
  }]
]);
const requestedPreset=presetParam.length===1?presets.get(presetParam[0]):null;
const presetStatus=requestedPreset?document.getElementById(requestedPreset.statusId):null;
if(presetStatus&&presetFields.every(field=>field.value===field.defaultValue)&&!rows.children.length){
  requestedPreset.fields.forEach((val,index)=>{presetFields[index].value=val;});
  requestedPreset.ingredients.forEach(addRow);
  presetStatus.hidden=false;
}else{
  examples.forEach(addRow);
}
// Preserve a user-controlled copy of demo inputs without transmitting supplier prices.
const copyDemoButton=document.getElementById('copyDemoRecipe');
if(copyDemoButton){copyDemoButton.addEventListener('click',async()=>{
  const status=document.getElementById('copyDemoStatus');
  const recipe=document.getElementById('recipeName').value.trim();
  const portions=document.getElementById('portions').value;
  const selling=document.getElementById('sellPrice').value;
  const ingredientLines=[...rows.children].map(row=>{
    const fields=[...row.querySelectorAll('input,select')].map(el=>el.value.trim());
    return fields[0]+': '+fields[1]+' '+fields[2]+' used; pack '+fields[3]+' '+fields[4]+' at £'+fields[5];
  });
  const content=['Mise en Price recipe calculator','Recipe: '+recipe,'Portions: '+portions,'Selling price per portion ex VAT: '+(Number(selling)>0?'£'+selling:'Not entered'),'Ingredients:',...ingredientLines,'Batch cost: '+document.getElementById('batchCost').textContent,'Cost per portion: '+document.getElementById('portionCost').textContent,'Food-cost GP: '+document.getElementById('gpPercent').textContent].join('\n');
  try{
    if(!navigator.clipboard || !navigator.clipboard.writeText)throw new Error('Clipboard unavailable');
    await navigator.clipboard.writeText(content);
    const oldFallback=document.getElementById('recipeCopyFallback');
    if(oldFallback)oldFallback.remove();
    if(status)status.textContent='Recipe details copied. Keep them to refer to when adding your recipe in the app.';
  }catch(error){
    if(status){
      status.textContent='Clipboard copy is unavailable. Select and copy the recipe details below before continuing.';
      let fallback=document.getElementById('recipeCopyFallback');
      if(!fallback){
        fallback=document.createElement('div');
        fallback.id='recipeCopyFallback';
        const label=document.createElement('label');
        label.htmlFor='recipeCopyText';
        label.textContent='Your recipe details';
        const textarea=document.createElement('textarea');
        textarea.id='recipeCopyText';
        textarea.readOnly=true;
        textarea.rows=9;
        textarea.style.width='100%';
        const selectButton=document.createElement('button');
        selectButton.type='button';
        selectButton.className='demo-secondary';
        selectButton.textContent='Select all recipe details';
        selectButton.addEventListener('click',()=>{textarea.focus();textarea.select()});
        fallback.append(label,textarea,selectButton);
        status.insertAdjacentElement('afterend',fallback);
      }
      const textarea=fallback.querySelector('textarea');
      textarea.value=content;
      textarea.focus();
      textarea.select();
    }
  }
});}

const carryDish = document.getElementById('carryDish');
if (carryDish) {
  let appTab, draft, acknowledgmentTimer, clickedCampaign;
  const ACKNOWLEDGMENT_TIMEOUT_MS = 12000;
  function clearAcknowledgmentTimer() {
    if (acknowledgmentTimer) clearTimeout(acknowledgmentTimer);
    acknowledgmentTimer = undefined;
  }
  const appOrigin = new URL(carryDish.href).origin;
  const status = document.getElementById('dishTransferStatus');
  const originalLabel=carryDish.textContent;
  let sentBatch='',changed=false;
  function editedDish(){
    if(sentBatch){
      changed=true;
      carryDish.textContent='Send updated dish to the app';
      status.textContent='You changed the dish after sending a copy ('+sentBatch+' batch). Send the updated dish and use the new tab.';
    }else if(!draft)status.textContent='';
  }
  const form=document.getElementById('demoForm');
  form.addEventListener('input',editedDish);
  form.addEventListener('change',editedDish);
  form.addEventListener('dish-replaced',editedDish);
  form.addEventListener('click',event=>{if(event.target.closest('#addIngredient,.demo-remove'))editedDish();});
  function showTrialFallback(message) {
    clearAcknowledgmentTimer();
    if(!appTab){sentBatch='';draft=null;}
    status.textContent = message + ' This link opens sign-up without your dish. Use “Copy my recipe details” below first so you can add it manually. ';
    const link = document.createElement('a');
    link.href = carryDish.href;
    link.textContent = 'Start my free trial in this tab';
    status.append(link);
  }
  carryDish.addEventListener('click', event => {
    event.preventDefault();
    if (acknowledgmentTimer && appTab && !appTab.closed && !changed) {
      window.mepTransferOutcome?.('waiting');
      status.textContent = 'Your dish is being sent. Check the app tab or wait here for confirmation.';
      try { appTab.focus(); } catch {}
      return;
    }
    calculate();
    if (document.getElementById('demoError').textContent) {
      window.mepTransferOutcome?.('invalid');
      status.textContent = 'Complete the highlighted costing details before continuing.';
      const invalid=form.querySelector('[aria-invalid="true"]');
      if(invalid)invalid.focus({preventScroll:true});
      (invalid||document.getElementById('demoError')).scrollIntoView({block:'center'});
      return;
    }
    sentBatch=document.getElementById('batchCost').textContent;
    changed=false;carryDish.textContent=originalLabel;
    draft = {
      name: document.getElementById('recipeName').value.trim(),
      yield: Number(document.getElementById('portions').value),
      sellingPrice: Number(document.getElementById('sellPrice').value),
      ingredients: [...rows.children].map(row => {
        const [name, qty, qtyUnit, pack, packUnit, price] = [...row.querySelectorAll('input,select')].map(field => field.value);
        return {name, qty:Number(qty), qtyUnit, pack:Number(pack), packUnit, price:Number(price)};
      })
    };
    clearAcknowledgmentTimer();
    clickedCampaign = window.mepCalculatorCampaign?.();
    appTab = window.open(carryDish.href + '&from=calculator', '_blank');
    if (appTab) {
      status.textContent = 'Keep this calculator open until the app receives your dish.';
      const pendingTab = appTab;
      acknowledgmentTimer = setTimeout(() => {
        if (appTab !== pendingTab || !draft) return;
        window.mepTransferOutcome?.('timeout');
        showTrialFallback('The app has not confirmed receipt of your dish. Your recipe is still here.');
      }, ACKNOWLEDGMENT_TIMEOUT_MS);
      window.mepTrialTabOpened?.(event);
    } else {
      // A blocked pop-up cannot complete the cross-tab handoff. Keep every entry intact.
      window.mepTransferOutcome?.('blocked');
      showTrialFallback('The app tab did not open. Your recipe is still here.');
      const copyButton = document.getElementById('copyDemoRecipe');
      if (copyButton) copyButton.focus();
    }
  });
  window.addEventListener('message', event => {
    if (!appTab || event.source !== appTab || event.origin !== appOrigin) return;
    if (event.data === 'mep-request-calculator-campaign-v1') {
      // The exact app tab requests this separately from the draft, and only
      // after opting in to app analytics. Website consent must still be active.
      const campaign = window.mepCalculatorCampaign?.();
      if (campaign && campaign === clickedCampaign) appTab.postMessage({type:'mep-calculator-campaign-v1', campaign}, appOrigin);
    }
    if (event.data === 'mep-request-calculator-draft' && draft) appTab.postMessage({type:'mep-calculator-draft', draft}, appOrigin);
    if (event.data === 'mep-calculator-draft-unavailable') window.mepTransferOutcome?.('unavailable');
    if (event.data === 'mep-calculator-draft-unavailable') showTrialFallback('The app could not keep the draft on this device. Your entries are still here.');
    if (event.data === 'mep-calculator-draft-received' && draft) {
      clearAcknowledgmentTimer();
      window.mepTransferOutcome?.('received');
      draft = null;
      if(changed){editedDish();return;}
      status.textContent = 'Your dish is in the app tab ('+sentBatch+' batch). Create your account there and open the confirmation email. If the link opens in another browser, come back to the app tab and sign in.';
    }
  });
}

// The public worked example is the source of truth for the optional preset.
// Set control values directly, not by dispatching input events: loading a
// supplied example should not count as a visitor calculating their own dish.
const loadSoupExample=document.getElementById('loadSoupExample');
if(loadSoupExample){
  const form=document.getElementById('demoForm');
  const portions=document.getElementById('portions');
  const sellPrice=document.getElementById('sellPrice');
  const status=document.getElementById('soupExampleStatus');
  let edited=false;
  const markEdited=()=>{edited=true;};
  form.addEventListener('input',markEdited);
  form.addEventListener('change',markEdited);
  form.addEventListener('click',event=>{
    if(event.target.closest('#addIngredient,.demo-remove'))markEdited();
  },true);
  if (startDish) {
    startDish.hidden = false;
    startDish.addEventListener('click', () => {
      if (edited && !window.confirm('Clear your current entries and start a new dish?')) return;
      const recipe = document.getElementById('recipeName');
      recipe.value = '';
      recipe.placeholder = 'Name your dish';
      portions.value = '1';
      sellPrice.value = '';
      rows.replaceChildren();
      comparison.open = false;
      comparisonPrice.value = '';
      addRow(['', '', 'g', '', 'kg', '']);
      clearExampleLabels();
      status.textContent = 'Enter your first ingredient. Change the portion count for a batch.';
      document.getElementById('demoAddStatus').textContent = '';
      edited = false;
      recipe.focus();
    });
  }
  function clearExampleLabels() {
    for (const preset of presets.values()) {
      const label = document.getElementById(preset.statusId);
      if (label) label.hidden = true;
    }
    document.getElementById('dishTransferStatus').textContent = '';
    form.dispatchEvent(new Event('dish-replaced'));
    document.getElementById('copyDemoStatus').textContent = '';
    document.getElementById('recipeCopyFallback')?.remove();
  }
  const picker = document.getElementById('dishExamples');
  if (picker) {
    picker.querySelector('.dish-options').hidden = false;
    picker.addEventListener('click', event => {
      const button = event.target.closest('button[data-dish]');
      const dish = presets.get(button?.dataset.dish);
      if (!dish) return;
      if (edited && !window.confirm('Replace your current entries with the selected dish?')) return;
      clearExampleLabels();
      status.textContent = '';
      document.getElementById('demoAddStatus').textContent = '';
      comparison.open = false;
      comparisonPrice.value = '';
      dish.fields.forEach((value, index) => { presetFields[index].value = value; });
      rows.replaceChildren();
      dish.ingredients.forEach(addRow);
      document.getElementById(dish.statusId).hidden = false;
      edited = false;
      picker.open = false;
      picker.querySelector('summary').focus();
    });
  }
  const measure=text=>text.match(/^(\d+(?:\.\d+)?)\s+(g|kg|ml|l|each)$/)?.slice(1);
  const price=text=>text?.trim().match(/^£(\d+(?:\.\d{2})?)$/)?.[1];
  const samplePortions=document.getElementById('soup-example-portions')?.textContent.trim();
  const samplePrice=price(document.getElementById('soup-example-price')?.textContent);
  const sampleRows=[...document.querySelectorAll('#soup-costing-ingredients tbody tr')].map(row=>{
    const [name,used,pack,packPrice]=[...row.cells].map(cell=>cell.textContent.trim());
    const use=measure(used||''), bought=measure(pack||''), cost=price(packPrice);
    return name&&use&&bought&&cost&&Number(use[0])>0&&Number(bought[0])>0&&family(use[1])===family(bought[1])
      ? [name,...use,...bought,cost] : null;
  });
  if(/^\d+$/.test(samplePortions||'')&&Number(samplePortions)>0&&Number(samplePrice)>0&&sampleRows.length&&sampleRows.every(Boolean)){
    loadSoupExample.hidden=false;
    loadSoupExample.addEventListener('click',()=>{
      if(edited&&!window.confirm('Replace your calculator entries with the 20-portion soup example?'))return;
      clearExampleLabels();
      if (comparison) comparison.open = false;
      document.getElementById('recipeName').value='Tomato soup, bread and butter';
      portions.value=samplePortions;
      sellPrice.value=samplePrice;
      rows.replaceChildren();
      sampleRows.forEach(addRow);
      edited=false;
      status.textContent='Soup example loaded. Change the tomato pack price to see how your cost and food GP move.';
    });
  }
}
