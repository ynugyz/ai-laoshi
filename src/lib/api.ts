import {modelSelection,sendToModel} from './modelLocal.ts';
import type {ChatStreamOutcome} from './chatStream.ts';
export interface ServiceAvailability {
  images?: boolean;
  available: boolean;
  model?: string;
}

export interface ServerStatus {
  thinking?: { available:true; remaining:number };
  thinkingModel?: string;
  library?: { uid:string; ready:boolean };
  accessRequired?: boolean;
  accessGranted?: boolean;
  courseAccess?: boolean;
  connected: boolean;
  model?: string;
  budgetRemaining?: number;
  sessionBudget?: number;
  sessionBudgetRemaining?: number;
  textAvailable?: boolean;
  audioAvailable?: boolean;
  text?: ServiceAvailability;
  audio?: ServiceAvailability;
}

export const THINKING_EMPTY = '深度思考次数已用完，已切回极速模式；如需加次请联系站长';
export function chatModel(server: ServerStatus, thinking?: boolean) {
  return thinking ? server.thinkingModel || server.model : server.model;
}

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfterSec?: number;
  rateScope?: 'session' | 'source';

  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.status = status;
    this.code = code;
  }
}


export async function fetchServerStatus():Promise<ServerStatus>{
  const selection=modelSelection()
  const enabled=!!selection
  return {courseAccess:true,accessRequired:false,accessGranted:true,connected:enabled,
    model:selection?.recipient,textAvailable:enabled,text:{available:enabled,images:false},
    audioAvailable:false,audio:{available:false}}
}
export const readStatus=fetchServerStatus
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatStreamRequestOptions {
  thinking?: boolean;
  images?: string[];
  model?: string;
  signal: AbortSignal;
  requestId: string;
  onDelta?: (textSoFar: string) => void;
}


export async function requestChatStream(messages:ChatMessage[],options:ChatStreamRequestOptions):Promise<ChatStreamOutcome>{
  if(!modelSelection() || options.images?.length)throw new ApiError(0,'not_connected')
  const ctrl=new AbortController()
  const abort=()=>ctrl.abort()
  if(options.signal.aborted)return {status:'aborted',text:''}
  options.signal.addEventListener('abort',abort,{once:true})
  let partial=''
  let timedOut=false
  const timer=setTimeout(()=>{timedOut=true;abort()},60000)
  try{
    const {status,answer,model,stream}=await sendToModel(messages,options.model,ctrl,text=>{
      partial=text
      options.onDelta?.(text)
    })
    if(timedOut)throw new ApiError(0,'timeout')
    if(stream)return stream
    if(!answer)throw new ApiError(status,'model_request_failed')
    if(ctrl.signal.aborted)return {status:'aborted',text:partial}
    return {status:'completed',text:answer,model,finishReason:'stop'}
  }catch(e){
    if(options.signal.aborted)return {status:'aborted',text:partial}
    if(timedOut)return {status:'interrupted',text:partial,code:'timeout'}
    throw e instanceof ApiError?e:new ApiError(0,'network_error')
  }finally{clearTimeout(timer);options.signal.removeEventListener('abort',abort)}
}
