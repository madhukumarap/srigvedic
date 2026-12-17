import test from "node:test";
import assert from "node:assert/strict";
import {resources,permissions,isAdmin} from "../src/config/resources";
import {buildBody,initialValues,validDate,statusOf,sanitizeRecord,displayValue} from "../src/lib/format";

test("product uses integer categoryId and boolean active, never unsupported category/status",()=>{
  const body=buildBody(resources.products.fields,{...initialValues(resources.products.fields),name:"Test lamp",price:"250.50",stock:"7",categoryId:"4"});
  assert.deepEqual(body,{name:"Test lamp",categoryId:4,price:250.5,stock:7,active:true});
  assert.equal("category" in body,false);assert.equal("status" in body,false);
});
test("edits send only changed fields and can deactivate",()=>{
  const row={id:1,name:"Lamp",price:"250.50",stock:7,active:true,categoryId:4};
  assert.deepEqual(buildBody(resources.products.fields,{...initialValues(resources.products.fields,row),active:"false"},row),{active:false});
  assert.deepEqual(buildBody(resources.products.fields,initialValues(resources.products.fields,row),row),{});
});
test("reject invalid integers and missing required inputs",()=>{
  const values=initialValues(resources.rooms.fields);
  assert.throws(()=>buildBody(resources.rooms.fields,{...values,name:"Room",templeId:"1.5",pricePerNight:"1500"}),/Temple/);
  assert.throws(()=>buildBody(resources.products.fields,{...initialValues(resources.products.fields),price:"10"}),/required/);
});
test("pooja does not send unsupported category",()=>{
  const body=buildBody(resources.poojas.fields,{...initialValues(resources.poojas.fields),name:"Pooja",price:"100",durationMinutes:"50"});
  assert.deepEqual(body,{name:"Pooja",price:100,durationMinutes:50,active:true});
});
test("courses, publications and events send title not name",()=>{
  const course=buildBody(resources.courses.fields,{...initialValues(resources.courses.fields),title:"Vedic basics",fee:"200"});
  assert.equal(course.title,"Vedic basics");assert.equal("name" in course,false);
  const pub=buildBody(resources.publications.fields,{...initialValues(resources.publications.fields),title:"Vedic texts"});
  assert.equal(pub.title,"Vedic texts");assert.equal("name" in pub,false);
  const event=buildBody(resources.events.fields,{...initialValues(resources.events.fields),title:"Festival",venue:"Temple",startsAt:"2027-01-01T09:00",endsAt:"2027-01-01T12:00"});
  assert.equal(event.title,"Festival");assert.equal(event.startsAt,new Date("2027-01-01T09:00").toISOString());assert.equal("startDate" in event,false);assert.equal("imageUrl" in event,false);
});
test("event end must follow start",()=>{
  assert.throws(()=>buildBody(resources.events.fields,{...initialValues(resources.events.fields),title:"Festival",startsAt:"2027-01-01T09:00",endsAt:"2027-01-01T08:00"}),/End time/);
});
test("panchanga date is UTC calendar day and details object, published is boolean",()=>{
  assert.equal(validDate("2027-02-29"),false);assert.equal(validDate("2028-02-29"),true);
  const body=buildBody(resources.panchanga.fields,{...initialValues(resources.panchanga.fields),date:"2027-01-01",details:'{"note":"example"}'});
  assert.deepEqual(body,{date:"2027-01-01T00:00:00.000Z",details:{note:"example"},language:"kn",published:false});
});
test("nullable input can be cleared; unsupported or malicious fields never sent",()=>{
  const row={id:1,name:"Lamp",description:"text",price:10,stock:1,active:true};
  const body=buildBody(resources.products.fields,{...initialValues(resources.products.fields,row),description:"",passwordHash:"not-allowed"},row);
  assert.deepEqual(body,{description:null});
});
test("correct statuses and roles; no invented operations",()=>{
  assert.equal(statusOf({active:false},"active"),"INACTIVE");
  assert.equal(statusOf({published:false},"published"),"DRAFT");
  assert.equal(permissions("users","SUPER_ADMIN").edit,false);
  assert.equal(permissions("products","FINANCE_ADMIN").create,false);
  assert.equal(permissions("products","STORE_ADMIN").create,true);
  assert.equal(permissions("products","SUPER_ADMIN").delete,false);
  assert.equal(permissions("products","SUPER_ADMIN",{delete:true,userEdit:false}).delete,true);
  assert.equal(isAdmin({id:1,role:"CUSTOMER"}),false);
  assert.equal(isAdmin({id:1,role:"SUPER_ADMIN",isActive:true}),true);
  assert.equal(isAdmin({id:1,role:"SUPER_ADMIN",isActive:false}),false);
});
test("defensive response filtering removes nested auth secrets and preserves public values",()=>{
  assert.deepEqual(sanitizeRecord({id:1,passwordHash:"bad",role:"CUSTOMER",user:{id:2,token:"bad"}}),{id:1,role:"CUSTOMER",user:{id:2}});
  assert.equal(displayValue("12.50","money").includes("12.50"),true);
});
