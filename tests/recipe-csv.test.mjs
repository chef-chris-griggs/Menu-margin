import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseRecipeCsv} from '../js/recipe-csv.mjs';
const sample=readFileSync(new URL('../marketing/recipe-costing-template.csv',import.meta.url),'utf8');
const header='Recipe,Ingredient,Quantity used,Pack quantity,Pack price GBP,Portions,Sell price ex VAT GBP,Unit';
test('imports the real template, skips unused formula rows and uses original inputs',()=>{
 const x=parseRecipeCsv('\ufeff'+sample.replaceAll('\n','\r\n'));
 assert.equal(x.name,'Roast tomato soup');assert.equal(x.yield,10);assert.equal(x.sellingPrice,5);
 assert.deepEqual(x.ingredients.map(r=>r.unit),['g','g','ml','ml']);
 assert.equal(x.ingredients.length,4);assert.equal(x.ingredients[2].price,1.5);
});
test('reads quotes, comma in a name, explicit zero, and older files without units',()=>{
 const x=parseRecipeCsv(header.replace(',Unit','')+'\r\n"Pie, lunch","Chef ""A"" salt",1,5,0,2,');
 assert.equal(x.name,'Pie, lunch');assert.deepEqual(x.ingredients,[{name:'Chef "A" salt',qty:1,pack:5,price:0,unit:''}]);assert.equal(x.sellingPrice,0);
});
test('rejects missing/invalid numbers, multiple recipes, unsafe text and unsupported units',()=>{
 for(const row of ['X,Y,1,5,,2,3,g','X,Y,1,0,2,2,3,g','X,Y,1,5,-1,2,3,g','X,Y,1,5,2,1.5,3,g','X,Y,1,5,2,2,3,oz','X,=FORMULA,1,5,2,2,3,g','X,Y,1,5,2,2,3,g\nOther,Z,1,5,2,,,g','X,Y,1,5,2,2,3,g\nX,Z,1,5,2,3,,g','"X,Y,1,5,2,2,3,g','X,Y,1,5,2,2,3,g,extra'])assert.throws(()=>parseRecipeCsv(header+'\n'+row),Error,row);
 assert.throws(()=>parseRecipeCsv(header.replace('Portions','Ingredient')+'\nX,Y,1,5,2,2,3,g'),/headings/);
});

test('rejects inputs that cannot be represented faithfully in costing and the GBP preview',()=>{
 for (const row of [
  'X,Y,1,0.0000001,2,2,3,g',
  'X,Y,0.0000001,5,2,2,3,g',
  'X,Y,1,5,2.001,2,3,g',
  'X,Y,1,5,2,2,0.000001,g'
 ]) assert.throws(()=>parseRecipeCsv(header+'\n'+row),/decimal places/);
});
