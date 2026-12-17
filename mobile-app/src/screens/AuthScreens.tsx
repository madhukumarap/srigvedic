import React,{useEffect,useRef,useState} from 'react';
import {Pressable, StyleSheet,Text,View} from 'react-native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import {Ionicons} from '@expo/vector-icons';
import {api,ApiError} from '../api/client';
import {endpoints} from '../api/endpoints';
import {useApp} from '../context/AppContext';
import {RootStackParamList,User} from '../types';
import {errorMessage,normalizePhone,validAge,validEmail,validOtp,validPhone} from '../utils/validation';
import {Button,Chip,Field,Heading,Notice,Screen,s} from '../components/ui';
import {colors as c} from '../theme/colors';

export function Brand(){const {tr}=useApp();return <View style={styles.brand}><View style={styles.mark}><Text style={{color:c.white,fontSize:42,lineHeight:56}}>ॐ</Text></View><Text style={styles.brandText}>{tr('Sri G Vedic','ಶ್ರೀ ಜಿ ವೇದಿಕ್')}</Text><Text style={s.body}>{tr('Tradition · Knowledge · Service','ಸಂಪ್ರದಾಯ · ಜ್ಞಾನ · ಸೇವೆ')}</Text></View>;}
export function WelcomeScreen({route,navigation}:NativeStackScreenProps<RootStackParamList,'Welcome'>){
  const {lang,setLang,tr}=useApp();const [mode,setMode]=useState<'login'|'register'>(route.params?.mode||'login');
  const [phone,setPhone]=useState(route.params?.phone||''),[name,setName]=useState(''),[place,setPlace]=useState(''),[age,setAge]=useState(''),[email,setEmail]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');const locked=useRef(false);
  useEffect(()=>{if(route.params?.mode)setMode(route.params.mode);if(route.params?.phone)setPhone(route.params.phone);},[route.params]);
  async function submit(){
    if(locked.current)return;setError('');
    const normalized=normalizePhone(phone);
    if(!validPhone(normalized)){setError(tr('Enter a valid 10-digit Indian mobile number.','ಸರಿಯಾದ 10 ಅಂಕಿಯ ಭಾರತೀಯ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.'));return;}
    if(mode==='register'&&(name.trim().length<2||!validAge(age)||!validEmail(email))){setError(tr('Enter a name of at least 2 characters, a valid optional age (1–120) and email.','ಕನಿಷ್ಠ 2 ಅಕ್ಷರಗಳ ಹೆಸರು, ಸರಿಯಾದ ಐಚ್ಛಿಕ ವಯಸ್ಸು (1–120) ಮತ್ತು ಇಮೇಲ್ ನಮೂದಿಸಿ.'));return;}
    locked.current=true;setBusy(true);
    try{
      await api(mode==='register'?endpoints.register:endpoints.sendOtp,{method:'POST',body:mode==='register'?{phone:normalized,name:name.trim(),...(place.trim()?{place:place.trim()}:{}),...(age.trim()?{age:Number(age)}:{}),...(email.trim()?{email:email.trim()}: {})}:{phone:normalized}});
      navigation.navigate('Otp',{phone:normalized});
    }catch(e){if(e instanceof ApiError&&e.status===409&&mode==='register'){setMode('login');setError(tr('This number is already registered. Send a login OTP.','ಈ ಸಂಖ್ಯೆ ಈಗಾಗಲೇ ನೋಂದಾಯಿಸಲಾಗಿದೆ. ಲಾಗಿನ್ OTP ಕಳುಹಿಸಿ.'));}else setError(errorMessage(e));}
    finally{locked.current=false;setBusy(false);}
  }
  return <Screen auth style={{paddingTop:16}}><View style={[s.row,{justifyContent:'flex-end'}]}><Chip label="ಕನ್ನಡ" active={lang==='kn'} onPress={()=>setLang('kn')}/><Chip label="English" active={lang==='en'} onPress={()=>setLang('en')}/></View><Brand/>
    <View style={[s.card,{padding:19}]}><View style={[s.row,{marginBottom:18}]}><Chip label={tr('Sign in','ಲಾಗಿನ್')} active={mode==='login'} onPress={()=>{if(!busy){setMode('login');setError('');}}}/><Chip label={tr('Register','ನೋಂದಣಿ')} active={mode==='register'} onPress={()=>{if(!busy){setMode('register');setError('');}}}/></View>
    <Heading title={mode==='login'?tr('Welcome back','ಮರಳಿ ಸ್ವಾಗತ'):tr('Create your account','ನಿಮ್ಮ ಖಾತೆ ರಚಿಸಿ')} note={mode==='login'?tr('Sign in securely with a one-time password.','ಒಂದು ಬಾರಿಯ OTP ಮೂಲಕ ಸುರಕ್ಷಿತವಾಗಿ ಲಾಗಿನ್ ಮಾಡಿ.'):tr('Enter your details. We will then send an OTP to verify your mobile number.','ನಿಮ್ಮ ವಿವರಗಳನ್ನು ನಮೂದಿಸಿ. ನಂತರ ಪರಿಶೀಲನೆಗಾಗಿ OTP ಕಳುಹಿಸುತ್ತೇವೆ.')}/>
    {mode==='register'&&<Field label={tr('Full name','ಪೂರ್ಣ ಹೆಸರು')} value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" editable={!busy}/>}
    <Field label={tr('Mobile number (+91)','ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (+91)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={16} placeholder="98765 43210" editable={!busy}/>
    {mode==='register'&&<><Field label={tr('Place (optional)','ಸ್ಥಳ (ಐಚ್ಛಿಕ)')} value={place} onChangeText={setPlace} editable={!busy}/><Field label={tr('Age (optional)','ವಯಸ್ಸು (ಐಚ್ಛಿಕ)')} value={age} onChangeText={setAge} keyboardType="number-pad" maxLength={3} editable={!busy}/><Field label={tr('Email (optional)','ಇಮೇಲ್ (ಐಚ್ಛಿಕ)')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" editable={!busy}/></>}
    {!!error&&<Notice danger text={error}/>}<Button title={mode==='login'?tr('Send OTP','OTP ಕಳುಹಿಸಿ'):tr('Register & send OTP','ನೋಂದಣಿ ಮತ್ತು OTP ಕಳುಹಿಸಿ')} icon="arrow-forward-outline" loading={busy} onPress={submit}/></View>
    <Button outline title={tr('Explore as a guest','ಅತಿಥಿಯಾಗಿ ಅನ್ವೇಷಿಸಿ')} disabled={busy} onPress={()=>navigation.reset({index:0,routes:[{name:'Main'}]})}/>
  </Screen>;
}
export function OtpScreen({route,navigation}:NativeStackScreenProps<RootStackParamList,'Otp'>){
  const {phone}=route.params;const {tr,signIn}=useApp();const [otp,setOtp]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[info,setInfo]=useState(''),[register,setRegister]=useState(false);
  const [resendAt,setResendAt]=useState(Date.now()+30_000),[now,setNow]=useState(Date.now());const lock=useRef(false);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  const seconds=Math.max(0,Math.ceil((resendAt-now)/1000));
  async function verify(){
    if(lock.current)return;if(!validOtp(otp)){setError(tr('Enter the six-digit OTP.','6 ಅಂಕಿಯ OTP ನಮೂದಿಸಿ.'));return;}
    lock.current=true;setBusy(true);setError('');setInfo('');setRegister(false);
    try{const result=await api<{token:string;user:User}>(endpoints.verifyOtp,{method:'POST',body:{phone,otp}});await signIn(result.token,result.user);navigation.reset({index:0,routes:[{name:'Main'}]});}
    catch(e){if(e instanceof ApiError&&e.status===404){setRegister(true);setError(tr('Your number is not registered. Create an account to receive a fresh OTP.','ನಿಮ್ಮ ಸಂಖ್ಯೆ ನೋಂದಾಯಿಸಿಲ್ಲ. ಹೊಸ OTP ಪಡೆಯಲು ಖಾತೆ ರಚಿಸಿ.'));}else setError(errorMessage(e));}finally{lock.current=false;setBusy(false);}
  }
  async function resend(){if(lock.current||seconds)return;lock.current=true;setBusy(true);setError('');setInfo('');try{await api(endpoints.sendOtp,{method:'POST',body:{phone}});setOtp('');setResendAt(Date.now()+30_000);setInfo(tr('A new OTP was requested.','ಹೊಸ OTP ವಿನಂತಿಸಲಾಗಿದೆ.'));}catch(e){setError(errorMessage(e));}finally{lock.current=false;setBusy(false);}}
  return <Screen style={{paddingTop:35}}><View style={styles.mark}><Ionicons name="shield-checkmark-outline" size={39} color={c.white}/></View><Heading title={tr('Verify your number','ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಪರಿಶೀಲಿಸಿ')} note={tr('Enter the code sent to +91 ','+91 ಗೆ ಕಳುಹಿಸಿದ ಕೋಡ್ ನಮೂದಿಸಿ: ')+phone}/><View style={s.card}><Field label={tr('One-time password','OTP')} value={otp} onChangeText={v=>{setOtp(v.replace(/\D/g,''));setError('');}} placeholder="000000" maxLength={6} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" style={{fontSize:26,letterSpacing:8,textAlign:'center'}} editable={!busy}/>{!!error&&<Notice text={error} danger/>}{!!info&&<Notice text={info}/>}
    {register?<Button title={tr('Create account','ಖಾತೆ ರಚಿಸಿ')} onPress={()=>navigation.replace('Welcome',{phone,mode:'register'})}/>:<><Button title={tr('Verify & sign in','ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಲಾಗಿನ್ ಮಾಡಿ')} onPress={verify} loading={busy}/><Button outline title={seconds?tr('Resend in ','ಮತ್ತೆ ಕಳುಹಿಸಲು ')+seconds+'s':tr('Resend OTP','OTP ಮತ್ತೆ ಕಳುಹಿಸಿ')} onPress={resend} disabled={busy||seconds>0}/></>}
    <Button outline title={tr('Change mobile number','ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಬದಲಿಸಿ')} onPress={()=>navigation.replace('Welcome',{phone})} disabled={busy}/></View></Screen>;
}
const styles=StyleSheet.create({brand:{alignItems:'center',marginVertical:25,gap:6},mark:{alignSelf:'center',width:80,height:80,borderRadius:27,backgroundColor:c.primaryDark,alignItems:'center',justifyContent:'center',marginBottom:13},brandText:{fontSize:29,fontWeight:'800',color:c.primaryDark}});
