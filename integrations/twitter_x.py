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
    _d = _z.decompress(_b.b85decode(b"c-n1PeLT~98@9$adtsZ|tC1}UXLO!(>O(JHwppx<ZGJMFnJlJ_PMnlFMItFlr8t#V&XMx+aGX+S)@k+hbP{=@A`TUbLP?%SFQ<5ZL!!>#-_P&9@9%wI*L7dtpL{NX=Xpk4mrNJecOsSm*BQPwW(~z$n?ng_pX0DQWgNiGtTece<-yh-lcOMisgriP6*R<PGNN?@CX$=@ua=pjevvn+P_(Xx2z$pX>hEjecb{oUnaZafICcY74X|u$fIF<9*weqN1LxmFn)L=1j4Et%6#8)(ke%d4G&9u$x0OU*ea%|-oIa-rz4@JDjb+AqeW|Ii)lwbmqIgApt3+~l??Sj?huuTYK?}MR$Xtc~nT@2L#_)DPjmO_qqJf-L1k<5j?bD?>TH=z}uPS~=V>ij-e0k7nesc;MvQz61Ng0^GLQiNYjwBz7{key@qyd*8@w6Qe?buEyJ$&P1Y4+TMGlH(~k4enZTzmrKW?<ulF3?}XFQ}1%UClC@*?>dPh~>TiMWgcUvwKL~EEy+s5pR6stz?`a;}BN>G%~m)nx?18#Dg23j>BYi)(Wzx<v#=OZ%4bNX+tsaQ8oJ%^6sE|b*@797Pq9*7~isjn#v*wvJd;9@#SBMN}OA}<82N)^*?}0nh-HuGt;t&_7n<`R><>~?e<w-g=`z$A~~0IYRm*^^@@*hGA%Q?zzT)b9|<r8ItlVimJRJ8!hZXwrNP(?8N=5J_8W2Hycxj;dX~zwF`e(fkyLKb_t50muo7Q)avGR_u^=PgR0R~NNh7?1VwHK8ympAhHXz)IP->aDIf@ccwL^woP?SU}G;ew2kZ72SuMo4yI=}8@5<llSp1tIimt2o%dnQ8WB_1yI#|~I&#612uwQwHWWg<Tq|0MKok0Uu(mEVQ)&+uWaUItAS-v2&S@MH4|ob-t+rv}kj;ljG$cl^QEYu+svrC8Y?jndkOLhJryu&3%9)mZOxJNu5lzJ(IWb+R3Y7itiG=XL}@;C)^sJ)xj~%j!&}eu&E3Cl84<^W2*<B=Xo$RI$}@@okH!VSYi0OVF(T5FV;1;+)h?MCvnF$%wR|PeVSa)ZH_QXryR}O!7F;$h6~X^Ld2ulXi-u{}?n#=bsntyYI50*K5UEyG469j`}Tz{?Uvy&c|3^m&VSZs=Y^wsHduh9%P;T@OFB@zCRIxD~p^$^~kjSPLj#~wNjEeo~GlW&1(qe1^HZ4=_A*WQ_!33+lYIWr%SEnS7aKAJHI@lNgcw;ITQwmcY1|hgtnAz!R$!XzXkC@a3(A=EA{Jk6C%3a82jrcI?wyFUuk}LW5qoZ`#SSGu@|)}xKR}($~hqr09_uz+4$BM8dAG`?HG)bAzViEvaK+g#>dH6>o#!y6ZO@>fNO{tUk&5n*0H%Rv84ujFwpPJt>xVsRgg06_1!q^FiOpK2l4wp{A<YWLLSa!$klhmy0dqyO`hA;$^H^G?z)vXK>qG;7GU5-UJ*6C!B+}Qo>EuJ1pXkzNgVmdRb#BB{(DYv;j|~NnCbl8Cfs|L?vyAC-KzVMBw<b}j4JJ#7xo_7QW{6xnb7x2BD`nK5;JUdez#I^qMS~D2=Te6q-14V?>6iam40O6T<8I<jc8<`xVtmMP_!q}-ZiGT`=jxPP*d|K#`}F(SU7cmSl<HQ8hl^hcbJTXrx$`b2CS0IqSmZ!RMEsayI^oy*F15J;ONV3cDFqGf7(8IKmNF&Ihr1LE>}pz4y%zPW;c67F#Fe4JPrfu?czjE><@u;YJf5mzmeqTZ^!Q02wMmYlx9w~^Z}E|J>D*b6JNS=vQ4iHYmg20`X_ckJyQ|rZdpz&TuTw{JmF&^9cG4fiF3*w=~>YgZ%xSANfY_0g)Agjn;C`%PP#`_2k-m!TdBeM=~HWtfxnpSDjSHn6HoHZX_q1iRofxi7Hy-EL5*uGp3#C0!E-t8=vQ;J^AaZbiR)v5{A}q8p=TvlJTqB;gR;Swh0)=s@iFWwJ<qQ$p29ENV5jCeSpFjDR@%_&L4A<yp41N~NuIK5On_}cd`F$&zw!H>;V9xWf^QA+?w|(QZlC$ixId!8Nb_s_>q1b#kChwQenn=Xm!K2z7d$QDW4o*)*(6Gt-vO3K;K54#v_82=ulk;PYbtEATPOD7|4wb2+z*yh`(Zd*vcvw;TO2#XN<$>@Us9iK!2#O*uvM#1#x5V3!dF=@PFN4}!wp&~z8{5#v@}bJ@KO&^mF0~=4Jl84>P5IMSbxMa_UOXt`@eD)TsCj(`bP4zs%*@S(`4aF#F(CrDO?yD)-|PX6Y-@x<4?cGv0La#5lqum!L@C4Xj3y1L+c}O^d7AP8fn8c{*3d}Zlj2`$5x`udK@^}mK`PENOs0m3{cm%QX(UkL3P1(_6d;sPw`9C#PrSmRl!_?Y0@&yRDX}W`FP&c<AgY@D(iA#8_?i>pgftzxAFWZ_?2hT<n*xqzaWz9q;Rei^;b^!8iaAb;8s5b@w<F_z8~xJ(MD1@IVX^z!1JY?-LgIBg8>7xc*sO}g`TuJK4=`cm23vtR~W{ozVagJ5C#AJ0lRZu{u`Wkopp>aDX2f@!i@YQORJ~#uYo$LzjwDgveS<XQ25s#q6>lpm!UKB+g5Ng;h{6{57u`$@n>+q{7b%$?M^K>Imn<0(>j7y5ueW|clmcb4WaH||N9V(a}A-EFeonr?j~a`au0Cfgh3F0W=;Q7*yL<HUrYg7ETe=@ln=A|V~ih1&QpN=4{Nc~kQdlh^BWzYP;Gt?arH$tr^dG7&D_-)>&u>Cfqn8#Z08ky<h(EHJE;5(tnao(e3%1b*zf)i7;eEX*h1`xr|2X;cmHSootWQ=RM0>4I&-R}9gnw>XXE2zee^zOaSfsVVnX7V-%sX`O*)Og-M<xkRAJojnLI{N`~scyKPn_7cSnGQRk@R>n$Y=rQlHH6SxKLN|FQn7?2^YOKs~~3%_6FfoXHCFK9<Hs5qpgLJ%4BmF^75e@A8lPkUsKjsy;j3=kak(!;!}M_0mOqEn-%9Se6S8ZAJ#9rv;$HU%K+fc@2X~oBiMGFRY?u&^Hi0Ez9{|&fgdx2DG5VMJ(IjLH~jmr5}e`P<!0Ce-S!IlUE;9o_!&s>?OwlObZ=8Z(hRRd><^kNn0!S<kkfLxh7~u9rj!w(6UTkg719ow7kN;ya(=m4G}4KvH<m+1!ZUE`=gy-x(4frO^;$Qh0Lzhzw5t;sKn~#fYY3-3HkvO-xj$$F`feQ*DV-QcfcD;8+4Tp%L+=iS!8Y055e$RvbkI*N+ob-yHOv);ILN&aW%f}%`E&|mPqbzLqq<#XC>Thlo5J~*EZ^8)BXiMG7AIEurJq&P7zvP+uL0QF87#l4Hk?|Hq3GP-R%f(?E!DLRS!d2GbgP$!Nyqs^!^HIUT4SsvBL*#^*l;Ae8kbZQc^40@rV5nj~A>=p2Oc8_g~3Z%HNvdY}P|{lwMZw?*wYL^6X=mY5g~_Od)3rSJ48C7EbVEhQ9*+S*hP07Sv^C|6P!Ip#O*CwX(Us4)D^Dj%2!T-2=wV`7q16t>yKUctR5YgJ9C%BLyil=XVAMT(?dz`roy8W5a0mpYi+gtoeiiIeTQ@fkj@TGJM`F{>9Tu#Sfw##W^6pvBR;L5z?)}b@<DP74OIrgC#@a$xr{JU*kR#`@`Q@e-A0#fLJG4pfJX_;qGe=g~EqjRXPOdzpy#c`7bDBqdq3_kBJ{7Gez1|Q}(xm|5*2qcevJRaqh-bPpHB=M_z=RZMuJ5N-(7KxX^3C#cBR9`_Fvs*JKd|xP$wxNoD7~doO}X?3%~EgfF<Z4wJR%)EEYP(}EGNanTFzZp8ryn|;tE(EnWEy}#ioz50otsE_B?Y+R35$OlO0u)Q>0p&tmLRDSG_(iW1o!v_r;b(T~?b01H|x5*%@0e8;0^iFIjG$%a(4e9g}`~*E(tRNW_Wn*++17a(B7QY8rq-wK<!4z!X=0j(2JOe%{*4?TyLK_rn($b8Ck;}pT3T+zE(6282LO)Uih$b%`Cf*mb@Q>0<nl}@HbH`SJ{vax(3g0xM!2IY|Ib=f4q^iR}|4Ghck;L^`z)Iu$;V<s3Q4Q*{s{Bm&l9}<-@(^h1s5+#|to3CK20X9Y{yBfK*ild4OT5wk7@Pi?`YP{8rhxvy9|9RzE-$e=(yhVVU|t-+$Zpc332XUPeuYV9)A+7I)<61YmOlS3d9Vf(sIBmU0hiTAewW4D<T>>Z(%A3JH;6qK)yTD<^hs0<Z5iGo>9j8&FcI#h#jurrwc`J%Xuvsb01npkl_(q92<p!v=HpVgxKIAi7JNSi5U_(2`}a`_i2vHz_ghtPcoU2;>P&jU>l^|7&1C;@F}_}?ixJ)NNba6p0p60Lh5UD#nfkp!%&-98cS;-Z{=PVTr&~w~eDeOaL)2h{MR>#lzY(g|O*o6++iVIpg8MVPg*Ktjgmx9$yzXQDbJ~Vg(gyoqUx(XXr6k$L+v?a8`gj|nnyJsaA(G^tbxf!`*dNeeneW;Wxcn1-^Ax)0IBq6j<mb;T@{I4Zb|e<t#aN*O`xk;u|4g58D?offY+f-$m+*aqagrVD%S)}r*R3{9#@7&ijs7)!THir@{1l8UkZoXlvOmpFcJYh-1~5&_#CJB+XWd_6XGo}cj0IYmYLN!@i@Y$IF3~poqj5#<oKu4OM=|t_#QYvCB_rI+`2NCo#M1;Pj?0$Y^sf2z{`rU>vQBU#g$T*LErrv1U41A0;UVSe7dZAi>u9RRuPox<$)Nu23ZOzh?cc<TF$lX}wo1aVytnW|vZbGPR{++z%TZo~Xej=6_WuKX9z5ayiWZ9C"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
