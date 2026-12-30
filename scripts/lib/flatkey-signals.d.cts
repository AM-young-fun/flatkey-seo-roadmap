import type {Order, Agenda, Slot} from "./flatkey-weekly.cjs";
export type Story={
 kind:"planned_hotspot"|"planned_model_series"|"rapid_hotspot";
 originCountry?:"US"|"BR"|"ES"|"JP"|"global";
 origin:"gsc"|"competitor"|"catalog"|"vendor"|"history";sourceUrl:string;
 observedAt:string;expiresAt:string;eventAt?:string;eventId?:string;catalogHash?:string;
 marketHash:string;researchHash:string;localIntentVerified:true;uniqueIntent:true;factsVerified:true;targetVerified:true
};
export type Channel=Story["kind"]|"regular"|"refresh"|"tool"|"unverified";
export type Marker={channel:Channel;story?:Story;sourceHash:string;orderId:string;proofMissing:boolean;expired:boolean;burst:boolean};
export const rapidPolicy:{maxAgeHours:72;eventsPerDay:null;eventsPerWeek:null;burstIndex:7};
export function current(o:Order,now:Date):boolean;
export function validateStory(o:Order,now:Date):boolean;
export function rapidSlot(o:Order,orders:Order[],otherWeeks:Agenda[],now:Date,occupied?:Slot[]):{reason:string}|{index:number;lane:"extra"|"rapid"};
export function channel(o:Order):Channel;
export function displayOrder(o:Order,now:Date):Marker;
export function sourceUrl(value:string):boolean;
export function burstSlots(orders:Order[],dates:string[]):Slot[];

export function approvedFlex(order:Order):boolean;
export function approvedExtra(order:Order):boolean;
export function approvedJapan(order:import("./flatkey-weekly.cjs").Order):boolean;
