// One recipe in the public Mise en Price template. Calculated spreadsheet
// columns are never read or evaluated; the app recalculates from raw inputs.
export const recipeCsvUnits = ['g','kg','ml','l','each'];
export const recipeCsvMaxBytes = 128 * 1024;
function cells(csv) {
 const rows=[];let row=[],cell='',state='start';
 const push=()=>{row.push(cell);cell='';state='start';};
 const end=()=>{push();rows.push(row);row=[];};
 for(let i=0;i<csv.length;i++){
  const c=csv[i];
  if(state==='quoted'){
   if(c==='"'){
    if(csv[i+1]==='"'){cell+='"';i++;}else state='closed';
   }else cell+=c;
  }else if(c===','){push();}
  else if(c==='\r'||c==='\n'){if(c==='\r'&&csv[i+1]==='\n')i++;end();}
  else if(c==='"'&&state==='start'){state='quoted';}
  else if(c==='"'||state==='closed')throw Error('Check the CSV formatting and export the template again.');
  else{cell+=c;state='plain';}
  if(rows.length>100||row.length>24)throw Error('Use the template for one recipe with up to 40 ingredients.');
 }
 if(state==='quoted')throw Error('A CSV field has an unclosed quote.');
 if(row.length||cell||state==='closed')end();
 return rows;
}
export function parseRecipeCsv(text){
 if(typeof text!=='string'||!text.trim()||text.length>recipeCsvMaxBytes||/[\u0000\ufffd]/u.test(text))throw Error('Choose a UTF-8 CSV file under 128 KB.');
 const [header,...rows]=cells(text.replace(/^\ufeff/u,''));
 const keys=header.map(value=>value.trim().toLowerCase());
 const required=['recipe','ingredient','quantity used','pack quantity','pack price gbp','portions','sell price ex vat gbp'];
 const allowed=[...required,'unit','ingredient cost gbp','cost per portion gbp','ingredient gp percent'];
 if(required.some(k=>!keys.includes(k))||keys.some((k,i)=>!allowed.includes(k)||keys.indexOf(k)!==i))throw Error('Use the Mise en Price template with its original column headings. Save it as a comma-separated CSV.');
 const ingredients=[];const recipe={name:'',yield:null,sellingPrice:null,ingredients};
 const num=(value,label,row,min,decimals=6)=>{
  const n=Number(value);
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)$/u.test(value)||(value.split('.')[1]?.length??0)>decimals||!Number.isFinite(n)||n>1e9||n<min)throw Error('Row '+row+': enter a valid '+label+' using a decimal point and up to '+decimals+' decimal places.');
  return n;
 };
 const label=(value,field,row)=>{
  if(value.length>120||/[\r\n\t]/u.test(value)||/^[=+@-]/u.test(value))throw Error('Row '+row+': use plain text for '+field+'.');
  return value;
 };
 for(const [i,row] of rows.entries()){
  const line=i+2,get=key=>(row[keys.indexOf(key)]??'').trim();
  if(row.slice(keys.length).some(v=>v.trim()))throw Error('Row '+line+': a value sits outside the template columns.');
  const dish=get('recipe'),name=get('ingredient'),qty=get('quantity used'),pack=get('pack quantity'),price=get('pack price gbp'),unit=get('unit').toLowerCase(),portions=get('portions'),sale=get('sell price ex vat gbp');
  if(dish){if(recipe.name&&recipe.name!==dish)throw Error('Import one recipe per file. Row '+line+' has a different recipe name.');recipe.name=label(dish,'recipe name',line);}
  if(portions){const n=num(portions,'portion count',line,1);if(!Number.isInteger(n)||n>100000||recipe.yield!==null&&recipe.yield!==n)throw Error('Use one whole-number portion count between 1 and 100,000. Check row '+line+'.');recipe.yield=n;}
  if(sale){const n=num(sale,'selling price',line,0,2);if(recipe.sellingPrice!==null&&recipe.sellingPrice!==n)throw Error('Use one selling price for the recipe. Check row '+line+'.');recipe.sellingPrice=n;}
  if(!(name||qty||pack||price||unit))continue;
  if(!name)throw Error('Row '+line+': enter the ingredient name.');
  if(unit&&!recipeCsvUnits.includes(unit))throw Error('Row '+line+': use g, kg, ml, l or each for the unit.');
  ingredients.push({name:label(name,'ingredient name',line),qty:num(qty,'quantity used',line,Number.MIN_VALUE),pack:num(pack,'pack quantity',line,Number.MIN_VALUE),price:num(price,'whole-pack price',line,0,2),unit});
 }
 if(!recipe.name||!recipe.yield||!ingredients.length||ingredients.length>40)throw Error('Enter a recipe name, a portion count and 1 to 40 ingredients.');
 return {...recipe,sellingPrice:recipe.sellingPrice??0};
}

// Separate editable template from the printable report. Reject lossy conversions.
export function recipeTemplateCsv(dish){
 const header=['Recipe','Ingredient','Quantity used','Pack quantity','Pack price GBP','Portions','Sell price ex VAT GBP','Unit'];
 const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
 const base={kg:'g',g:'g',l:'ml',ml:'ml',each:'each'};
 const scale=(amount,unit)=>{
  if(!['kg','l'].includes(unit))return amount;
  const scaled=Number(amount)*1000,rounded=Number(scaled.toFixed(6));
  if(Math.abs(scaled-rounded)>Math.abs(scaled)*Number.EPSILON*4)throw Error('Use up to six decimal places in grams or millilitres.');
  return rounded;
 };
 const lines=dish.ingredients.map((row,i)=>{
  const a=row.qtyUnit,b=row.packUnit;
  if(!recipeCsvUnits.includes(a)||!recipeCsvUnits.includes(b)||base[a]!==base[b]||row.priceEntered===false||row.price==null||row.price==='')
   throw Error('Check units and pack price for ingredient '+(i+1)+'.');
  const same=a===b;
  return [dish.name,row.name,same?row.qty:scale(row.qty,a),same?row.pack:scale(row.pack,b),row.price,
   i?'':dish.yield,i?'':dish.sellingPrice,same?a:base[a]];
 });
 const csv='\ufeff'+[header,...lines].map(row=>row.map(quote).join(',')).join('\r\n');
 parseRecipeCsv(csv);
 if(new Blob([csv]).size>recipeCsvMaxBytes)throw Error('This recipe is too large for a template CSV. Use an account backup.');
 return csv;
}
