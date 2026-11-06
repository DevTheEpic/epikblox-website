import test from 'node:test';
import assert from 'node:assert/strict';
import {PACKAGES126,selectedPackage126} from '../epikblox-blank/public/new/checkout126.js';

test('only listed packages select a fixed price; URL prices cannot override it',()=>{
 const expected={'80':99,'400':499,'800':999,'1000':1999,'2000':3999,'5000':5999};
 for(const [amount,cents] of Object.entries(expected)){
  const item=selectedPackage126('?package='+amount+'&price=0&cents=1');
  assert.equal(item.bobux,Number(amount));assert.equal(item.cents,cents);
 }
 for(const query of ['','?package=','?package=0','?package=400x','?package=400&package=80','?package=__proto__','?package=<script>','?package=toString'])assert.equal(selectedPackage126(query),null,query);
 assert.equal(Object.keys(PACKAGES126).length,6);
});
