import {generator} from './generator.mjs';
const input=process.argv[2]?JSON.parse(process.argv[2]):{};
console.log(JSON.stringify(generator.generate(input),null,2));
