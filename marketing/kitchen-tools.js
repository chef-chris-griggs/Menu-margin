(() => {
  const tool=document.querySelector('[data-tool]').dataset.tool;
  const $=selector=>document.querySelector(selector);
  const fields=[...document.querySelectorAll('.fields > label input')];
  const money=n=>n.toLocaleString('en-GB',{style:'currency',currency:'GBP'});
  const number=n=>n.toLocaleString('en-GB',{maximumFractionDigits:4});
  const up=n=>money(Math.ceil(n*100-1e-8)/100);
  const pct=n=>(100*n).toFixed(1)+'%';
  const result=$('#result');
  function requireValue(ok,message){if(!ok)throw new RangeError(message)}
  function count(n){requireValue(n>=1&&Number.isSafeInteger(n),'Use a positive whole number for guests or portions.')}
  function target(n){requireValue(n>=0&&n<100,'Enter a target GP below 100%.');return 1-n/100}
  function add(name='',amount='',unit='g'){
    const row=document.createElement('div');
    row.className='ingredient';
    row.innerHTML='<input aria-label="Ingredient name" maxlength="64" placeholder="Ingredient"><input type="number" required min="0" max="100000000" step="any" inputmode="decimal" aria-label="Original amount" placeholder="Amount"><input aria-label="Unit" maxlength="10" placeholder="Unit"><button type="button" aria-label="Remove ingredient">×</button>';
    [name,amount,unit].forEach((v,i)=>row.children[i].value=v);
    row.lastElementChild.onclick=()=>{row.remove();update(true)};
    $('#ingredients').append(row);
    return row;
  }
  function calculate([a,b,c,d,e,f]){
    switch(tool){
      case 'buffet-pricing': {
        count(a);
        const prepared=Math.ceil(a*(100+b)/100-1e-9), total=prepared*(c+d+e);
        const price=up(total/a/target(f));
        return [['Minimum per guest, ex VAT',price],['Portions to prepare',prepared],['Total food cost',money(total)],['Cost per paying guest',money(total/a)]];
      }
      case 'food-waste-yield': {
        requireValue(a>0&&c>0&&c<=a&&d>0,'Enter positive weights and portions. Usable weight cannot exceed purchased weight.');
        return [['Cost per portion',money(b*d/(c*1000))],['Yield',pct(c/a)],['Cost per usable kg',money(b/c)],['Trim weight',number(a-c)+' kg'],['Trim value at purchase cost',money((a-c)*b/a)],['Whole portions',Math.floor(c*1000/d+1e-9)]];
      }
      case 'menu-price-vat': {
        requireValue(d>=0.01&&Math.abs(d*100-Math.round(d*100))<1e-7&&a>0,'Use a positive food cost and a rounding increment in whole pennies.');
        const net=a/target(b), price=Math.ceil(net*(1+c/100)/d-1e-9)*d;
        return [['Menu price including VAT',money(price)],['Minimum before VAT',up(net)],['Net sales at menu price',money(price/(1+c/100))],['Food GP at menu price',pct(1-a*(1+c/100)/price)]];
      }
      case 'ingredient-price-increase': {
        count(f);requireValue(b>0&&d>0&&e>0,'Pack weights and portion size must be positive.');
        const change=(c/d-a/b)*e/1000;
        return [['Weekly cost change',money(change*f)],['Per portion change',money(change)],['Old cost per kg',money(a/b)],['New cost per kg',money(c/d)],['52 weeks at this volume',money(change*f*52)]];
      }
      case 'wedding-catering-profit': {
        count(a);
        const sales=a*b,cost=a*c+d*e+f+fields[6].valueAsNumber,left=sales-cost;
        return [['Event balance',money(left)],['Sales excluding VAT',money(sales)],['Costs entered',money(cost)],['Balance per guest',money(left/a)],['Break-even per guest',up(cost/a)],['Margin after entered costs',sales?pct(left/sales):'No sales']];
      }
      case 'recipe-scaling': {
        count(a);count(b);
        const rows=[...document.querySelectorAll('.ingredient')];
        requireValue(rows.length,'Add an ingredient to scale the batch.');
        return [['Scaled batch cost',money(c*b/a)],['Scale factor',number(b/a)+'×'],...rows.map(row=>{
          const [name,quantity,unit]=row.children;
          requireValue(name.value.trim()&&quantity.valueAsNumber>0&&unit.value.trim(),'Complete each ingredient name, positive amount and unit.');
          const amount=quantity.valueAsNumber*b/a;
          return [name.value.trim(),(amount<0.0001?amount.toPrecision(3):number(amount))+' '+unit.value.trim()];
        })];
      }
    }
  }
  function update(edited=false){
    result.replaceChildren();
    try{
      requireValue([...document.querySelectorAll('.fields input')].every(input=>input.validity.valid),'Fill in all amounts using non-negative numbers up to 100 million.');
      const rows=calculate(fields.map(input=>input.valueAsNumber));
      for(const [label,value] of rows){
        requireValue(!/^(?:NaN|[-+]?£?∞)$/.test(String(value)),'Check the amounts and units.');
        const line=document.createElement('div'),title=document.createElement('span'),output=document.createElement('strong');
        title.textContent=label;output.textContent=value;line.append(title,output);result.append(line);
      }
      if(edited)document.dispatchEvent(new Event('kitchen-result'));
    }catch(error){
      if(!(error instanceof RangeError))throw error;
      result.textContent=error.message;
    }
  }
  function reset(){
    fields.forEach(input=>input.value=input.defaultValue);
    if($('#ingredients')){
      $('#ingredients').replaceChildren();
      add('Tomatoes',1500,'g');add('Stock',2,'litres');
    }
    update();
  }
  if($('#add'))$('#add').onclick=()=>{add().firstElementChild.focus();update()};
  $('.fields').addEventListener('input',()=>update(true));
  $('#reset').onclick=reset;
  reset();
})();
