/* Recipe scan interpreter. This module never modifies recipes or prices. */
const UNIT={g:"g",gram:"g",gramme:"g",grammes:"g",grams:"g",kg:"kg",kilogram:"kg",kilograms:"kg",ml:"ml",millilitre:"ml",milliliter:"ml",milliliters:"ml",millilitres:"ml",l:"l",litre:"l",liter:"l",liters:"l",litres:"l",each:"each",ea:"each",piece:"each",pieces:"each",pcs:"each"};
const amount=/^(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(kg|kilograms?|g|gram(?:me)?s?|ml|millilit(?:re|er)s?|l|lit(?:re|er)s?|each|ea|pieces?|pcs)\b\s*(?:of\s+)?(.+)$/i;
const tail=/^(.+?)\s*[:,-]?\s*(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(kg|kilograms?|g|gram(?:me)?s?|ml|millilit(?:re|er)s?|l|lit(?:re|er)s?|each|ea|pieces?|pcs)\s*$/i;
const section=/^(ingredients?|method|instructions?|directions?|preparation)\s*:?\s*$/i;
const pairedIngredient=/^(.+?)\s+(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(kg|kilograms?|g|gram(?:me)?s?|ml|millilit(?:re|er)s?|l|lit(?:re|er)s?|each|ea|pieces?|pcs)\b\s+(.+?)\s+(\d+(?:[.,]\d+)?|\d+\/\d+)\s*(kg|kilograms?|g|gram(?:me)?s?|ml|millilit(?:re|er)s?|l|lit(?:re|er)s?|each|ea|pieces?|pcs)\s*$/i;
// A multi-column PDF can yield two ingredient cells as one OCR row.
// Split only when BOTH cells have complete quantities. Never guess a missing unit.
function splitPairedIngredient(line){
 const m=pairedIngredient.exec(line);
 if(!m)return [line];
 if(!/[a-z]/i.test(m[1])||!/[a-z]/i.test(m[4]))return [line];
 return [m[1]+' '+m[2]+' '+m[3],m[4]+' '+m[5]+' '+m[6]];
}

const action=/^(step\s*\d+|preheat|heat|cook|mix|stir|bake|simmer|serve|add)\b/i;
function number(s){const f=/^(\d+)\/(\d+)$/.exec(s);return f?Number(f[1])/Number(f[2]):Number(s.replace(",","."));}
function ingredient(line){
 const raw=line.replace(/^\s*(?:(?:[-*]\s+|•\s*)|\d+[.)]\s+)/,"").trim();
 const counted=/^([1-9]\d{0,3})\s+(eggs?|onions?|lemons?|limes?|carrots?|apples?|potatoes|tomatoes|peppers?)$/i.exec(raw);
 if(counted)return {name:counted[2],qty:Number(counted[1]),qtyUnit:'each',needsReview:false,source:raw};
 const multiple=/^([1-9]\d{0,3})\s*[x×]\s*(.+)$/i.exec(raw);
 const mixed=/^(\d*)\s*([½¼¾])\s*(.+)$/.exec(raw);
 const measured=multiple?multiple[2]:mixed?(Number(mixed[1])+({'½':0.5,'¼':0.25,'¾':0.75})[mixed[2]])+' '+mixed[3]:raw;
 const first=amount.exec(measured),last=first?null:tail.exec(raw),m=first||last;
 if(m){
  const candidateName=(first?m[3]:m[1]).replace(/\s*\(notes?\s+\d+\)\s*/gi,' ').trim();
  // Ingredient alternatives such as 'silken or soft tofu' are names, not uncertain quantities.
  if(/\d/.test(candidateName))return {name:raw,qty:null,qtyUnit:null,needsReview:true,source:raw};
  const numeric=first?m[1]:m[2];
  if(/^\d+[,.]\d{3}$/.test(numeric)){
   const factor=multiple?Number(multiple[1]):1;
   const choices=[...new Set([number(numeric)*factor,Number(numeric.replace(/[,.]/,''))*factor])].filter(n=>n>0&&n<=100000);
   return {name:candidateName,qty:null,qtyUnit:UNIT[(first?m[2]:m[3]).toLowerCase()],choices,needsReview:true,source:raw};
  }
  const qty=number(first?m[1]:m[2])*(multiple?Number(multiple[1]):1),unit=UNIT[(first?m[2]:m[3]).toLowerCase()],name=candidateName;
  if(Number.isFinite(qty)&&qty>0&&qty<=100000&&unit&&name.length<=200)return {name,qty,qtyUnit:unit,needsReview:false,source:raw};
 }
 if(multiple||mixed)return {name:raw,qty:null,qtyUnit:null,needsReview:true,source:raw};
 const unmeasured=/^(\d+(?:[.,]\d+)?|\d+\/\d+)\s+(.+)$/.exec(raw);
 if(unmeasured&&/[a-z]/i.test(unmeasured[2])&&!/^[-+]/.test(raw)){
  const name=unmeasured[2].replace(/^(?:tbsp|tsp|tablespoons?|teaspoons?)\s+/i,'').replace(/,.*$/,'').replace(/\s*\(notes?\s+\d+\)/gi,'').trim();
  return {name,qty:null,qtyUnit:null,needsReview:true,source:raw};
 }
 if(raw.length<=200&&/[a-z]/i.test(raw)&&!action.test(raw))return {name:raw,qty:null,qtyUnit:null,needsReview:true,source:raw};
 return null;
}
export function parseRecipeText(text){
 if(typeof text!=="string"||text.length>30000)throw Error("Invalid or oversized recipe text.");
 const lines=text.split(/\r?\n/).map(x=>x.trim().replace(/^(?:[☐□☑✓]\s*|\[\s*\]\s*)/,'' )).filter(Boolean).slice(0,180);
 let name="",yieldCount=null,inIngredients=false,uncertainYield=false;const ingredients=[],warnings=[];
 if(text.split(/\r?\n/).filter(x=>x.trim()).length>180)warnings.push("Only the first 180 lines were interpreted. Add missing ingredients manually.");
 for(const line of lines){
  if(/^\d{1,2}:\d{2}\b/.test(line)||(/\bfaq\b/i.test(line)&&/\bvideo\b/i.test(line))){warnings.push('Ignored screenshot clock or navigation text: '+line);continue;}
  if(/^\d+(?:[.,]\d+)?$/.test(line))warnings.push("Unattached OCR quantity: "+line+". Check the original; it was not assigned to an ingredient.");
  if(/^(?:method|instructions?|directions?|preparation)(?:\s*:|$)|^for serving\s*:?$/i.test(line))break;
  if(section.test(line)){inIngredients=true;continue;}
  // Read the recipe header only. A plating instruction is not a batch yield.
  const servings=!inIngredients&&/\b(?:serves|portions?|yield(?:s)?|makes)\s*:?\s*(\d+)\b/i.exec(line);
  const countLine=!inIngredients&&/^(\d+)\s+(?:portions?|servings?)\b/i.exec(line);
  const yieldMatch=servings||countLine;
  if(yieldMatch){
   const count=Number(yieldMatch[1]),tail=line.slice(yieldMatch.index+yieldMatch[0].length);
   // Only accept a portion count. Weights, containers and compound counts need a chef.
   const suffix=tail.split('|')[0].trim();
   const valid=countLine ? !suffix : /^(?:portions?|servings?|people|persons?|covers?)?$/i.test(suffix);
   if(!count||count>100000||!valid||/^portion\s*:/i.test(yieldMatch[0])||
      /\b(?:serves|yield|makes|portions?)\s*:?\s*\d/i.test(tail)||yieldCount!==null&&yieldCount!==count){
    uncertainYield=true;
   }else yieldCount=count;
   continue;
  }
  if(!inIngredients&&/^\d+\s*(?:[-–—/]|to\b|or\b)\s*\d+\s+(?:portions?|servings?)\b/i.test(line)){
   uncertainYield=true;continue;
  }
  if(inIngredients&&(/^(?:plus extra|torn into|finely chopped|REFRIGERATED until|\(find a recipe)/i.test(line)||/^\d+(?:[.,]\d+)?\s*mm\b.*thick/i.test(line))){
   if(ingredients.length)ingredients.at(-1).source+=' '+line;
   warnings.push('Check preparation or additional quantity: '+line);continue;
  }
  if(inIngredients&&/^(?:SAUCE\s+[A-Z ]+|FOR\s+THE\s+[A-Z ]+|TO\s+SERVE)$/.test(line)){warnings.push('Check section heading: '+line);continue;}
  if(!name&&!ingredients.length&&!inIngredients&&!servings&&!amount.test(line)&&!tail.test(line)&&!/^recipe\b/i.test(line)&&!/^[\d•*-]/.test(line)){name=line.slice(0,120);continue;}
  if(inIngredients||/^\d/.test(line)||amount.test(line)||tail.test(line)){
   const parts=inIngredients?splitPairedIngredient(line):[line];
   for(const part of parts){const item=ingredient(part);if(item){inIngredients=true;ingredients.push(item);if(item.needsReview)warnings.push("Check quantity and unit: "+item.name);}}
  }
 }
 if(uncertainYield){yieldCount=null;warnings.push('The yield is unclear or conflicting. Enter the actual number of portions.');}
 if(!yieldCount)warnings.unshift("Confirm number of portions.");
 if(!ingredients.length)warnings.push("No ingredients identified. Check the source.");
 return {name:name||"Scanned recipe",yield:yieldCount,ingredients,warnings,requiresReview:true};
}
export function prepareRecipeImport(parsed){
 if(!parsed||!Array.isArray(parsed.ingredients))throw Error("Invalid recipe scan.");
 return {name:String(parsed.name||"Scanned recipe").slice(0,120),yield:Number.isInteger(parsed.yield)&&parsed.yield>0?parsed.yield:1,sellingPrice:0,targetGp:70,
 ingredients:parsed.ingredients.map(item=>({name:String(item.name||"").slice(0,200),qty:Number.isFinite(item.qty)&&item.qty>0?item.qty:0,qtyUnit:UNIT[item.qtyUnit]||"g",pack:0,packUnit:(["ml","l"].includes(item.qtyUnit)?"ml":item.qtyUnit==="each"?"each":"g"),price:0,priceEntered:false,priceBookId:null,priceLinkMode:"manual",priceBasis:"unknown"}))};
}
