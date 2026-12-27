'use strict';
// Synthetic data only. No customer or carrier identifiers from a deployed store.
const user={id:902100,phone:'9000000001',name:'Demo Buyer',role:'CUSTOMER',isActive:true,
  email:'buyer@example.invalid',place:'Bengaluru'};
const recipient={name:user.name,phone:user.phone,email:user.email,line:'1 Demo Lane',
  city:'Bengaluru',state:'Karnataka',pincode:'560016'};
const product={id:18,sku:'SGV-NV-S3',name:'Steel Naivedya Bowls, Set of 3',active:true,price:225,
  stock:10,description:'Sample product for the local delivery demo.',category:'Pooja samagri'};
const pack={length:5,breadth:5,height:5,weight:1};
const rates=[
  {courier_company_id:901,courier_name:'Demo Express',rate:55,estimated_delivery_days:1},
  {courier_company_id:902,courier_name:'Demo Economy',rate:45,estimated_delivery_days:3},
];
const checkout={paymentMethod:'COD',checkoutId:'demo-order-9021-local',recipient,
  expectedPaise:22500,items:[{productId:product.id,quantity:1}]};
const scans={
  1:['AWB assigned','Tracking number assigned','Basavanagudi, Bengaluru'],
  3:['Pickup scheduled','Store pickup confirmed','Basavanagudi, Bengaluru'],
  42:['Picked up','Parcel collected from the store','Basavanagudi, Bengaluru'],
  18:['In transit','Parcel sorted at the city hub','Richmond Town, Bengaluru'],
  17:['Out for delivery','Courier left the local delivery hub','Dooravani Nagar, Bengaluru'],
  7:['Delivered','Parcel handed to the recipient','Dooravani Nagar, Bengaluru'],
  21:['Undelivered','Delivery attempted. Recipient unavailable.','Dooravani Nagar, Bengaluru'],
  9:['Return initiated','Courier accepted a return to the sender','Dooravani Nagar, Bengaluru'],
  46:['Return in transit','Parcel returning via the city hub','Richmond Town, Bengaluru'],
  10:['Returned to sender','The store received the parcel','Basavanagudi, Bengaluru'],
};
const india=ms=>new Date(ms+330*60000).toISOString().slice(0,19).replace('T',' ');
module.exports={user,recipient,product,pack,rates,checkout,scans,india,id:9021,pickupName:'Demo Store',pickupPin:'560004'};
