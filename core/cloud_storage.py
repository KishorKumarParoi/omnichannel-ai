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
    _d = _z.decompress(_b.b85decode(b"c-n1Oe>@X-AGd~$na%9?#{4|LZd}iuC!YLjwqZ4lZ8lqe4#OfU<tlX7T30TL#8XNlHSHmslRPDN^~92><VU&`BQ9D!58ZX;*>cHre}7(|@Avz8f8L+>=lzYcLegF3f?lh&%)PP=l+WhuXbpgo>J1o~`0Q*je9VP~Ch-@D<&3o%%8OK}o+?#TW7IX4Mr_YI{f-D9Gs@yyLu$hxk$wEWIT?V2zew=@7TG%~hLo+HRNBT%-BzPTj&gp#*o2_m8-yU%d4|;+b&bYgWSQfm7XIDln+YDUwy<K5kDu%$1BiZ>fho41tY)AJwqB4sP`gaySx$`k9XHd=si$s&L4-M1+8Jc;oP>QOrmn`2)yGQS=oK(!H0VyC4*vuYM^q$x55n&MFA-8~UGrNG|E9?%st2Q)^P>pG+M6e&kkoek5AmvT^N3rB1TSZ7eMEUSfc4FZ5DIa2E$=j<^jZwQm^`V(2Yn}G(mjCn?1!<LF0%3v1Ne(n<5$KHo}|GKC90mAQJ<M7u$-{-*xz>GnCDIgV9a`bd8a|YJa!44f^<B?vie~*nVyiw?A|yitz};T969d#bpv?ti3BnPnUu5PvM8&aWc@1}2Xc7fhYkn8&8F=`Uzy*0mWbV(IXR7IOG)vOR*Wlwogz!W{rd!zRnxxFuZSb_iR`^;SI6}DH*q#$n)5M_VlnK3zF;73#)(@GEva!4Ouaw<8cu{ZcW-9j%XY~5X%ExXyf(x86}`0DiQjHLEq70v6S52>o~^;1A~e19HJHMwOvSvSD<3D2ZfCx^kEY$gBvB+03!K}wB<iVSbmYbg<Cr|p>1OWQA1L4USRuX>TKSRj&6plBA-Jq$oe4snC~QUDncB%N7S%rC;_8GpXbEEhU!G&Z{QjYU<@~}mwAHA;`YV1xrWU_;#8%5Rm;K34qP-I<|DEW^uS}*?tRETs8ruEE)R`Q(bTL0@Al4FgKq~M?jyi@_peAM{dhK45;~>ipTvoUZaUT0eq)U$cVyeSuy~tf9z7w~Yg3kB#Yx8|!jlv=cEUak{69Ag<6}JGdeR_YCcig2PcX@wx4V;<hK5=`4Rfl6o9{bPx|G@tq><D<@-%6~18&cChexs=Eokdg!47^w$nHP5GWbg*W=vwhb^Whl@RQG+F{G67vNnd<*-Bf(|%Qv?-kUPke=ggvdahvHrzzflZxj6cbydV_snN`5M@PnhP@zT}5o!j`2KkLWe79#_$A6<`de(A}(1RPd7QQOllSDABqaS}gKU}^UAFvl%bEt{;ZM^<f7GfHc+AqA<5XL=TeA&I7Luvti9dLVW97otA%aiZyj!9OnmHT{2&4=gFtncBkd4ukkLl?tGQ$}CJ9s^p0TDowvq$=yEnCGBe?_x#*h!RokwDUz-K-ffvJ^L*J)U-JQ<#BgVZoY5PHqct54GR2KJ(`sOk#!{d+b?`q7;sKO>T7J24Ye3&rr|K1pE}vcMukc>1MaY3uOddz=OIwgE@^ey-iB^J>cpmPx{@r2<pmbj(C9pD?dv;at)Muu9woiS`j~K|t(GKhj;&Hmy`fK<#mS9sQu6^g`-)riM_O(<bJtort)#Y?hu9n{+rRUc0KgOZ@XOm=0?@LChm+rUr>okuK^JQEK85CgvWyjV-K`I-56aB%w6MoO8D!CrzXG8|a2Ur(ew3JVxwE~sZfv%0#$1kzDw@foA+ZpxjatWHJJi$b-dhRLw1JtdK<x97;jvErC7TYPdpew=m(r`@KL9jk@#)0}ue^3?2FHW26UK1nrP2+o-E+lux8T;iQGZZh*XKA&IpkoPNYgnydP-5bz>;c2zbI#!nh{5VaNc-16<SpTYEBE38F6XU-Az%Cr`pRLp-^uyz$Nup1qI+^N;Z3Im2Ar#@%j(yoJftu2TU#Fl`_hh9Lm!&jjsBRgjSuHyHYf`N(D+e1T65sY+Z1Bqw$tNye<>=RZi}tOFT|MypDT|9eeuGRcbZXpBLOZ=Z|gCnbeV#^mYq*Ayoh99g^f(_=8ss*$MvF1!eS%sVHbmsF5$aazZ1VB^UXQl(tLc#2Tgn))drrJ79*uzmuIougRs@fKCqVXzIe8aZhpJ<`M03-pGmRdzPLQrz*dLAf*t_~H<rMyLQRaN;H8<D?~^zWLv`xc=4<0~68sTS+kI5{4O|Az9MI~Y_g>$EP=+HOVfDxnH5Vb>(XkAla=Xms?_bofU%8Za(k7}S@Z!eXHo$;yPBKl9v#yMf_-pes49txh!w2F`V8>-bZ~SBHuzEyc!N>UG`3pM;j6?fSX7Cv@u7Wc$u?v4t)b?>cKD^%v{w7P<Oe+2~KaR-jF9|{;|Fv!jpFiW<Z1roS?`D6_JAMoW!2jwS_HV?5db5#~tW%%%{HshfQswO5Ah`c{H+FAK+qBO8;L+vyn;h9R`6HVvLuOIDaO0>WSrDqM*wBnV;zX&3j;Oar6#Y%525~y^pVM;P712W?Oi0PYAQ<ws9lya$S(}3X-nDVmENCD~r$46n@z29f2lh^<qi-fni6?)MI{3$u82Ltz$z+zSJjf8PO68tL^gb2ii>+tXn*IXp(H;g1>)z|@9)dS!-ci_$xL#wmWjQ{I=*}I+A<FM;boir*Bl^Md6i?h+y>d4Qd;ejknPEke_X_;bX?O)kDI!wK?jR@;Pra!5sDm~3TXgX+CrA39JnRnwRAgW(fcKs{7~hSOFJJ`iU{|jd{KKfBBY(K~x2Gsxeaiocc~5~_So&fo>K0^jMSnVv3%t#rItVU;hG#VS0q0d9PTlhSf~EQ%XW*q7ZSvKDH*lF0dxMMkhdI2k0R<BdYSH0`e~E1p)yF`Qa3_ZZ=<gGtL2?iMd|=nSE`E)ip%jbo>(U@NLE~@U=>0RPXb^TOK<<|D(#<9zmr*9r=s)d0eY@a9ZU12XPn>+tuqJPzgq@c09EUaI_!~Lva}MQ2LO~;+QJV;w{k3$yH9Cj7u<Kzg(*M9=e;(($9k0oFWTk)H{ca;`Y5r@F*RBGW^WQ|lxkDxe?>$Nd2}T`wXIGW}Dl#hA(k2Hj=Ep3@pG<3mls-vB%Qh*h2&_Bc6nzP>fzg+10w_Hei6oA?iW>}ur*>hAAv*IRved+>`hs!CfPB>8P`q(L`pdi(^V25)I#1iP+UU}1ZCs@yu&%+JX-<ZhkV9$UoYJE0V8iG3mV+z!B{5P&59aWQ$~{ataN02}A2h5=G&!_Q)oIANhLce2A&o&rsm8(k6ao<Fzc%b<&p}lR`e=IFeT%4{%$;dujXxZYV|}8Jb<aTQH{hw^HkJ#Z@*I=kvZ4@>;F?2JGx(Mw1tLvQX#D5T@C=9>wl(UuHIG$RP646kvZ&3*k80EKg;6c936brjEE0V=e<vKM&BBK275cOBQH}#ecARMf(D;uE#DjUUrPS@9%7UW=JJWp(eu#dQO<VF;XOItOCHUfH{!Dv5p1r?}iPr3|(0bH_>ivGHTJ*0XTq}3jmP9$OU|`VCT>XF7(bt$rTd=0SbSNe7m~aDT#*U-m=ez`8u;s#2d_;eEcBs8!EBj%Lg|Ks2Xa3`>#?h8{Ow#yd(>!5M94bfSPauTxc<uf@?}RT%Z=1zae+TcRJ4Li{?q*wroKgr01`}~Q`p`kjNcO}w;`7Lsz;E{n5r!=y?1%d6#t9LfxOlofPR;L&iHKa{kAAl*j##{F;<Z_LmuX_O4fF!)MyeU}(1{=zd?8uq{Lc6P6Lt9ARE*L0cLv_h*j5z?=}$WtPVJPcaR6KDmc{phv_zM$*Z7aZAb{mBsc~nFAB=4x?zKMuT95yeMJz>PS+AKt?S2aZ7<|y@W&T==e~;LNU3LPD%hlCKxHKw*Lbj9#om#^Kmde%x;A#)lf@B4M8E+Xqai)O<$0GegDw9L&(GzpK(VG9=ESFffLf<$Qi}!2vD^sCDSay&ylU+$|tby!L_xqG)Kgj4dp=sDweqSyzP<m9rG##@MG=m2xCHfto?yox=;W&-{HW?^~c0uz0BEHVddCXaGRqM|LL)Ir=132Ght$1H$GONM(-h>!`FsgMH<==&{GLhhZO&G{E4lYyB%n<vR<72d>-viqS)Z_cW4$x88fEw6?X(w!vX8!ck+f6r{=*-WIU1$@qt5yOzlGa*@Km?2)LSz2w|E`TcU}tuLQ_xWFeEf_L&rezcw*Pxy>gGcC(x+m0zUV?dd%YGvC#)jil&(LSmq3qhIV*>Kx?j}3+!}Lb&6oTRQR{00MfRybLR|qW=QRAaeJMvE=D?e%WN0h?=5A#0ff9|sopuQOkv^!}i7v{VoFq`Yg_%@aVsq3$E(E4LP2h2UTihRskgJl*&yC=NLfSTB=)yX!{%Q1|6tM!ox~$kpThir(+u4}#14o(O*r)bf4L+LxUDej}sx`tcqr?Oc1BGBn?CvMk=od&H=RNp;_j(_4"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
