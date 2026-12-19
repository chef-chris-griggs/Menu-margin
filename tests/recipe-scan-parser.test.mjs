import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRecipeText,prepareRecipeImport} from '../js/recipe-scan-parser.mjs';

test('reads printed recipe title, yield and metric quantities',()=>{
 const scanned=parseRecipeText('Chicken curry\nServes: 10\nIngredients\n1.5 kg chicken breast\n500 g onions\nCoconut milk 800 ml\nMethod\nStir and cook for 20 minutes');
 assert.equal(scanned.name,'Chicken curry');
 assert.equal(scanned.yield,10);
 assert.deepEqual(scanned.ingredients.map(i=>[i.name,i.qty,i.qtyUnit]),[['chicken breast',1.5,'kg'],['onions',500,'g'],['Coconut milk',800,'ml']]);
 assert.equal(scanned.requiresReview,true);
});
test('unknown units or missing quantities need explicit review, never guessed',()=>{
 const scanned=parseRecipeText('Soup\nIngredients\n2 tbsp oil\nSalt to taste\n300 g carrots');
 assert.equal(scanned.ingredients.length,3);
 assert.equal(scanned.ingredients[0].needsReview,true);
 assert.equal(scanned.ingredients[1].qty,null);
 assert.match(scanned.warnings.join(' '),/Confirm number of portions/);
});
test('import never fabricates pack price or saves automatically',()=>{
 const imported=prepareRecipeImport(parseRecipeText('Stew\nServes 4\nIngredients\n250 g beef'));
 assert.equal(imported.ingredients[0].price,0);
 assert.equal(imported.ingredients[0].priceEntered,false);
 assert.equal(imported.ingredients[0].priceBookId,null);
 assert.equal(imported.yield,4);
});
test('rejects invalid source sizes',()=>{
 assert.throws(()=>parseRecipeText('x'.repeat(30001)));
});
test('titleless ingredients and trailing measurements are retained',()=>{
 for(const text of ['Ingredients\nSalt to taste\nOlive oil 200 ml','Olive oil 200 ml\n500 g onions']){
  const p=parseRecipeText(text);assert.equal(p.ingredients.length,2);assert.equal(p.name,'Scanned recipe');
 }
});
test('ambiguous thousands separators and split measurements require correction',()=>{
 const p=parseRecipeText('Soup\nIngredients\n1,000 g carrots\n500\ng onions');
 assert.ok(p.ingredients.every(i=>i.qty===null));
 assert.equal(prepareRecipeImport(parseRecipeText('Soup\nIngredients\n200 ml olive oil')).ingredients[0].priceLinkMode,'manual');
});
test('ranges, mixed fractions, negative quantities and extra measurements never become a plausible wrong amount',()=>{
 const p=parseRecipeText('Soup\nIngredients\n200-300 g carrots\nOlive oil 1 1/2 l\n-200 g onions\n200 g flour 100 g sugar');
 assert.equal(p.ingredients.length,4);assert.ok(p.ingredients.every(i=>i.qty===null));
 assert.equal(parseRecipeText('Soup\nServes 2.5\nIngredients\n500 g onions').yield,null);
});
test('unquantified capitalised ingredients survive and inline method text is excluded',()=>{
 const p=parseRecipeText('Soup\nIngredients\nBLACK PEPPER\n500 g carrots\nMethod: chop and simmer\n200 g water');
 assert.equal(p.ingredients.length,2);assert.equal(p.ingredients[0].name,'BLACK PEPPER');assert.equal(p.ingredients[0].qty,null);
});

test('two-column Korean soup PDF is split into 15 measured ingredients without cross-column mixing',()=>{
 const text=[
  'Korean Tofu & Ginger Soup',
  'Korean-inspired vegan soup | Yield: 20 portions | Preparation and cooking: approx. 30 minutes',
  'Ingredients',
  'Vegetable stock 5 litres Light soy sauce 150 ml',
  'Silken or soft tofu 1.5 kg Gochugaru (Korean chilli flakes) 25 g',
  'Fresh ginger, finely grated 120 g Sesame oil 60 ml',
  'Garlic, minced 80 g Rice vinegar 80 ml',
  'Spring onions 250 g Sugar 30 g',
  'Shiitake or chestnut mushrooms 600 g Pak choi 500 g',
  'Carrots, julienned 300 g Sesame seeds 40 g',
  'White miso paste 120 g',
  'Method',
  '1. Build the base',
 ].join('\n');
 const result=parseRecipeText(text);
 assert.equal(result.yield,20);
 assert.equal(result.ingredients.length,15);
 assert.deepEqual(result.ingredients.map(i=>[i.name,i.qty,i.qtyUnit]),[
  ['Vegetable stock',5,'l'],['Light soy sauce',150,'ml'],
  ['Silken or soft tofu',1.5,'kg'],['Gochugaru (Korean chilli flakes)',25,'g'],
  ['Fresh ginger, finely grated',120,'g'],['Sesame oil',60,'ml'],
  ['Garlic, minced',80,'g'],['Rice vinegar',80,'ml'],
  ['Spring onions',250,'g'],['Sugar',30,'g'],
  ['Shiitake or chestnut mushrooms',600,'g'],['Pak choi',500,'g'],
  ['Carrots, julienned',300,'g'],['Sesame seeds',40,'g'],
  ['White miso paste',120,'g']
 ]);
 assert.ok(result.ingredients.every(i=>!i.needsReview));
});

test('header yields ignore plating instructions and reject ranges or conflicts',()=>{
 const scan=header=>parseRecipeText('Croquettes\n'+header+'\nIngredients\n1 kg potatoes\nMethod\nServe 2 pieces per person.');
 assert.equal(scan('Makes 20 portions').yield,20);
 assert.equal(scan('20 portions').yield,20);
 for(const header of ['','Serves 4 to 6','Serves 4-6','Serves 4–6','4–6 portions','Serves 10\nYield: 6','Makes 8 pieces','Serve 2 pieces per person']){
  const x=scan(header);assert.equal(x.yield,null,header);assert.match(x.warnings.join(' '),/Confirm number of portions/);
 }
});

test('reject quantities disguised as portions and compound counts',()=>{
 for(const h of ['Portion: 250 g','Yield: 5 kg','Yield: 3 trays','Serves 2 adults and 2 children','Yield: 10 litres','Serves 10 plus 2 staff']){
  const scan=parseRecipeText('Soup\n'+h+'\nIngredients\n250g peas');
  assert.equal(scan.yield,null,h);assert.ok(scan.warnings.length);
 }
});
test('counted produce, compact fractions and multipacks keep the original line',()=>{
 for(const [raw,name,qty,unit] of [['2 x 400g tomatoes','tomatoes',800,'g'],['4 × 125g salmon','salmon',500,'g'],['1½ kg beef','beef',1.5,'kg'],['2 eggs','eggs',2,'each'],['4 onions','onions',4,'each'],['½ litre milk','milk',0.5,'l']]){
  const [r]=parseRecipeText('Soup\nIngredients\n'+raw).ingredients;
  assert.deepEqual([r.source,r.name,r.qty,r.qtyUnit],[raw,name,qty,unit]);
 }
});
test('ambiguous separators offer both interpretations without choosing one',()=>{
 const [row]=parseRecipeText('Soup\nIngredients\n1,500 g carrots').ingredients;
 assert.equal(row.qty,null);
 assert.equal(row.name,'carrots');
 assert.equal(row.qtyUnit,'g');
 assert.deepEqual(row.choices,[1.5,1500]);
});
