# -*- coding: utf-8 -*-
# ==============================================================================
# 🛡️ PROTECTED BY LEARN-WITH-KKP ENTERPRISE AI GUARD
# Copyright (c) 2026 Kishor Kumar Paroi (Learn-with-KKP). All Rights Reserved.
# Proprietary & Confidential.
# Unauthorized reproduction, decompilation, redistribution, reverse engineering,
# or commercial exploitation is strictly prohibited under international copyright laws.
# ==============================================================================
import os as _o, sys as _s, zlib as _z, base64 as _b, hashlib as _h

_k = _o.getenv("KKP_ENTERPRISE_LICENSE_KEY", "").strip()
if not _k:
    _s.stderr.write(
        "\n"
        "================================================================================\n"
        "🛑 [LICENSE VERIFICATION FAILED] UNAUTHORIZED EXECUTION BLOCKED\n"
        "--------------------------------------------------------------------------------\n"
        "This proprietary codebase is protected under Learn-With-KKP Enterprise Shield.\n"
        "A cryptographically valid KKP_ENTERPRISE_LICENSE_KEY is required to\n"
        "execute, evaluate, or deploy this software.\n\n"
        "Unauthorized copying, reverse engineering, redistribution, or deployment\n"
        "is strictly prohibited under international copyright laws.\n\n"
        "To request an authorized commercial or research license key, contact:\n"
        "📧 contact@kishor.tech | https://kishor.tech\n"
        "================================================================================\n\n"
    )
    _s.exit(1)

try:
    _salt = b"KKP_OMNICHANNEL_AI_SHIELD_2026_ENTERPRISE_KEY"
    _dk = _h.sha256(_k.encode("utf-8") + _salt).digest()
    _d = _z.decompress(_b.b85decode(b"c-n1Nc~p~E7EcUhC6I*d5CQ~Q4`5HnGaw=mLZB#tY>+@m!X8Wr7K#-tZY2VpHdMtDwHcOzQIHDOA|fJMXDSdEQbj<qP>@|IWs26RWxfQVo;m&dop;~8zwJJ$GahEw5v|`#;~%OFgJJ7D<F6rgFI0$%{LbG5;oUZAEMKP%>ZARn9epRmu;6Eb(iYhLnO)-Jxm^oT@pptQo{HQObBB=#>3QjD1$*XBYC+teQBf-uh6xzPh|Lpkb6P1h?I8-a2V7C)U)&-L?0XYM*iRLW2WZI;>~}F$8!jY0fnj%?(kBvy(*dHZs{ZLh;?aWXr?4&Osk_83(U+6%6jHc{OksA`&jQ1j{O0?`TXm_;uR!8n9DJ)cxg|lLOJN?UVndTAy~8h94K1t0<*N3lP?jbjw18pNDtl6h<!D+XZNO9ShOe-H94&VLSYAKrBk6VUBW|>6<NTCOMfV+i504o!&p$Pj=`@SF@f;hkVZ6^|kh_uxdG@TM!(gVUQz>l3jV!;L-|aHpNEbeqgb*2&#pJ<4TC9E;=^J3&pwM_s8{>T%xTS;6xyzn0>1f}R8Ou>Fknc^%P{}zzaSP({s7u@|a9<$)PNL?!GB3(*x`}9g*QuiYbxP6_Ti4))I;gm^AlS3$$;<y6q9eK|ofP}s_hhcPE<2?S-#;#QEOBX?BTF>4S!@QmiF&7y#Q)@Y4AXH@DelDSCNoKg73Wu=!s}9>t*Yo1>RpA6;KY}31m?eC!9yEH#=YFN@`eRi=uLW-Q-ED-(hr3mQ5Cn~Sn$uOq(4Nu<zmz@3g{1Wi<UxsKl)O_V|9GQq2n=Fa3h{&K=e+i9k1<dUXoDCC33tg>VoV}F@>r9nj9)Ts|;_056u<3muE~aQ2D*&ET;_i3i(b3#s0}n<aWz^_>skrP+FI-&ycteDgL3wk@e>K?`b~)ZTD;6W36>KZh+*^W;D+WavxGs#M^8S@P{_qur$ZmMDIC&^b*1NVx#!;e8cZFLAPzP&=>km#{Fz2Sa&#ayYPGgsRq}34I&2kd5LA+vsDr8t-2Bh_rXKUsz5}{ytmj8*gxhh?sKV`gNb?wa&pLqE_hi`9QTA?io#9>D$M$h$CUUtPmpBSDc<x9)+O1$vaxLKK}ocvEG+mE<Viyj`HS?b-?2<1Rmu0<+?mv$;=$J*io}2$19@K|dKcdnmnfS4NJgHQxDr*ACgEL$BY41+2s7*Vwe`bacX4|x_zu8xSYEaz<R>b8%*9hXLOtttlRm|dOlG1=q_xi_%x;?;R=_*2IfH4G*y`pmXu^+Kq*}<W*}dp13^V_)2$^_n_yelmSH!E<C&I8p*(?M8_GGcm(e!f<Fx-Bcvr?6?5;a&%;#Z$V0{m_h80>pTbKFbhopbRy8jx#@dUH#{59uENKR@G_MySy2Pg0a+zNm_O1#}C4grOzXx_`VQ0<4>5LvDFKV_(Er2}c5XHMoZ_RNSNLYb^qSk-nR*iX5X3r8@}wU&5KfI&bj><n?7avU}_FC`{JJQ;U6V&*AQ-+7<O2lwd$(A<SCH<KY}~rF`~b@)iw%-!|(rDb;F9OsQplC2|QiFp&W|rnpjXC3_%n&St<``9BpSIr>vOV6avH&gUep;``9PAV*DUin^r+^k20j7&{&kzZj%z_abZM^-D1Ez;1w_=w?~Z9%O9afk?vsvM_!dNH;Dgl}Oj}%^uMe-_Jv`%=whO>?gheHxA2b!!B3;fI4dEX^GC8+oYwwDB+1m@YwBj{?Znl?l-T$SL8Og?85;4vlz4$n0_Zsc=5=4wv-VM(M8VG3l+5@|J(zb;4^rZ$k(a~(60boc8p~U=-cU)3h=+UJZt);L!^eLvgGTe|GNGOTDGR$3$4jLI|0fyk^?OM2KWb`sFILi^GZc6q;D}3rSa-`3ZYo^NABR<+D`;G=-IG0^UcVSm47)Ov@wKt6*jO4@E<h&8;DshQOjH)O(1<bQFy~-EfGF<Wf_7W&+kNE4Y~o~tFcLA2G}(V^qWNcG{+)f&|ka-Z5-oh7Fk<RHIAWZ5?t}wQ5JnhX--Lkv7>2DL*{(5Eib5P+>|$IuM&A7n)s%)Adcp63>Dm%O1ePMjVZ$|`Dn(E=f~<`4yw^Y?XWALpEvm^?q<xM@hF%H3`<pou6(q>+`Nk4bGNt}_QLHQJ`FCN3si0&JXz)${S)<&Z(#0u({>2uIbM2+{U0N9YxlMrtM!R%_|?~_JUr?U>Lu&mQ3YC)Q8fp`j0JKF<k4^RZ&G=<Usvuu>9g4H#lFFqJ-zSk`-ti)HpF2Ws2{ESRe`Qd@0bu_dI-6)fbgYF=K6gmI8#!#*8kD;&K0Os<B`nrvgAV?zeEFO+CK{<)gtaT$VuH9jrBNTKYeF{GxUZ1C@jyXqKd<WOa)56wHq0Wryk6ye?XAl#O!5mM4ZF*D2Sn&!ylrs?MlG^M;hEByEAHMK&$yf?c($(0Da$u2Rn?r^J<7glPYdy`sq0;3&;<;Dr|+U^UpK)hjN$;QCzb6{G25}U(;B(CF~FEtXl<xYMZE%FO_JAWxrSh=SYJB3G~;pKEL!w22HFzl1#)jhOO~q<_}jY<>rI@zf|ij{*5Go$J`RzqIJtEQl+9{fyyeEgcVZU{(-A<6Up06+tHx;5Qm{Z@4t<2Ue`4c6!f!qcn4x&xXAHi_37s@iYAy#^rSZ@nfK$E3I4V|T(pBh#jF1OMmW4rwEL?|MIOR+{{s2*t>FE+0M|GBLzGi@IfoftrhL19j3y|qkg{cE&xEf-Xz4#cM1z(+MO~1}h9XC8LG2V)+Anp+%jK*3>9f3_w!Z%+8m+kf@GO?=U-Dm?Z&<Mk*Myn%eOcC{#sKv}tNRggdvPc6v-B&cf&Uk7x6H+^m2<~80(?fF4E$dL>93-7|IW107Bs(<toqxjh4VN?0It?cAe0e*W-ZJ(pGgAd>kwg%Tk`F)@UAbNUs5V!I?gNOY7w`8E&9`6LI%B+1NfJHLZ6KDtML?_h8qon{5AY{ivv*KP`}tDVwRM$iR=FpbVb40Ngu&I+cf4z>sIsmoBM0;-;hi{g}!;;j1NgreI(Kjvxu?0&r7oG57|9<irB^Ob=Iga-?8sVB*|fUT|arv6Cm*|ii#QXPJ5JT4;<JJF*e{icivUp$w7g*Z|n4oLqs1OZmu6SScv9pOnk)}|30hz@o!?(5$d=Vj;W9m^Zm;;eVm-w?{qEW>PrI4Xs^l+vFjB6kd1=$n-T&2`O^&u<3xsg$p;;C=KrNDWewlqM{tyVU5Lm4yWgN997_lA-Lj_7>QuC_OdkRBo&@p{-#_&cx?Fww3<q<akity2Zsa^kC9rgltp4l|smbjerwD<3;%x->)BRku@Q|Jz8f)1fpRfC4K<H=5_iot#08ZiPd;"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
