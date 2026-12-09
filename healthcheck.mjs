import http from 'node:http';
import {readPort} from './config.mjs';

const req=http.get({
  hostname:'127.0.0.1',port:readPort('PORT',8787),path:'/health',agent:false
},res=>{
  let body='';
  res.on('data',chunk=>{body+=chunk;});
  res.on('end',()=>{
    try {process.exitCode=res.statusCode===200 && JSON.parse(body).ok===true ? 0 : 1;}
    catch {process.exitCode=1;}
  });
  res.on('error',()=>{process.exitCode=1;});
});
req.setTimeout(2000,()=>req.destroy(new Error('Health check timed out')));
req.on('error',()=>{process.exitCode=1;});
