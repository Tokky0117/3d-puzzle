import {quality} from './quality.mjs';
const options=process.argv[2]?JSON.parse(process.argv[2]):{};
console.log(JSON.stringify(quality.generate(options),null,2));
