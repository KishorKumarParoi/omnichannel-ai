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
    _d = _z.decompress(_b.b85decode(b"c-n<mX;hP0wj~uHGbAB%0%0%$Dq?k)mb3~OLKtKW`9da=FiDUAPM}~TphO&Ks1j7vQV<zRkP<B$Z3aOaZ84Mu$fOX30t5wx$P+F5Dg7lNT5t7Q@Ap~v-gEZZXYX@m)&%aVTRv@m4oXe27a20{LjF7AepwhJS5f|vzfWV4Bz82rDL=;{adR`JDB4sUZg#D9LP;)AR#n;qt!Ck}2*r6pXM{OVlh36CL#~`UxOOg8R1j4@N#m&D@gx`8&%j`;FsAaNBmj7}j9-q@PNpH-ZElWHM0bfXo(kVv{6|hG&grbp5NyeEUZaJk3My%_Yss(->#^9*RzYjlbSvNirw_r+Xk)8njgV_2`$&JY`DqfyX+_78Sg<R=uPH)BeSIp%Xl}LVJa?uu%&{z`YTB67ZlR*7HdM-g-OY#GI>5mYo?&E7(1Nl+Y);f@<)7qzICzk&$u-(9yWyUH>)LE?^3ug)cHQ8JgpnCt{cgXY&mxhu(V|}RFa^ifob|-hX57f%!!$!2QdU%HIX}6bn!w|ttAP$DwD9a%t_d)?+^d1mUdBZfC@V&Z(j(FUxtrB2?e{1;@UN~|H2ScUX9KG6*;bU=xq8$>q@k|za-iJexABnfIiKDq555KQl`X^<@_Q12<lOm=L&m;#ku~B^>Qv;+#D*Sfu*Nbv#MQSp^p^-EpgH7^CQP|0FF>D8rDBfnZONd>Tj((yRp`8+Ya7#BeZtfPI|mb9hiKp0NU9PmK2U($^q43+W|jO`=irs6&xMh&GjYgS`-yf5=|ocXJE?mgHA?<X=m+9p8qO@^2QMOZ+&QS0Q&5&h$=>;<Q}EyUu}1qWjda}RjONeycL01N7xA;?!G57qeZn6HxoyX8#Jm{Vi&pP!C|MWWOAQn`nEz~%4HH5%T~Zi*gyoTAKG@`lEZEgj$;YbUF#+p?=6%}IcY<*^gfO={sDW_1$#LCxNf*Xw!EN?C*skBs!_GM~IqFklD7APqd6rwKQ($tUURQ2#?<B?xolLX9^DIbj7t)z9<tk|6>LwEy`TFztD^gpM3RV{|7)u3?-h(@t%-ISXVck#su?Lg#e>Y+uk$MQ%etUqH;pFO_d*06%H|``TN47ssq#R7Dc!$B<CWf=46+LU7gj0EiU6E+o8++ajh_?H$jN^OHOq+N%n<rbDp)Sj3A{d<P0lX3@i6d7)dq-n1P0GtPe2-2uI7#I@zvZ41DeUZ$kYI=7!2H`^q%1$SVd9Q~zoFJ&*YewfgbdAXTV;BSi?AH8eQS@%1Mw3u+wsvMZdM;GZp2!8X+ZvAb#BVV`=cwKL&BQz$yOUt<$^91gRZGJ#CO+Q^uCfXzTaK_yAic08LZ#;1Et7-e>fUHzTTsl+di}d)2uB2NXK>(Vn}YZI#G8Vj+3|8pZ_5iPNkA^6b;i@>_cie+m15tJD864E;{RlmKgG%pHZSfeoo^&)WjVkYgAQ8SESG*_mCWhor(j>iJg-wWWG(qG%Z*I-$CK}&eP60i=o3^a5gaML~ca1m!(in$5%{Ztvacx><DU=cXwJ4yz?CxFVWwBe^h}~+hjbkRty=3hitT}1s<|cz|litxD~_8LTV*Be|G_zqpLp>MQxj{BOLKnv|m&Z|EzpJHfe+<YQPtct3+zm&5sy-PO<_2(Eb!E$PXbD{c4%uhIh|U8YN57Fv*wqNmI5M@>5s>M=v2sj5&LrZbRWsM?~h{(lH|c7(9+`ZQiryoRbi8`jmuBodf6R5A(Z9Zi}h&Y2z^h4rhD9=yQ>qKz^1vikcVe50g8DUXiqhlil+Mm-v4P3dScs@&AiBW-gjjLFjyA6V#3}#6kW#qpIYOBap)013q->%M~FXOdjb}R(ZRwR?^vOS#*f4d9|d|nZHugwSeC(X!~e9r9km!9LH%j^nY&64KROAhCj(@hDH8SwUFOLrNE=pGTFn;dyH1JAHzO;N`edh$uM8~xLw&a%%hbaLrC`h2j$gXIy*O0Vr=xvK48|ocUT2cM^6mX<XzYp-b(X%QO{nIFUU_4tz?7X0=`qHAm!Rj>x_d3vGJh}oGST46$!Y0){n_6j#<Lz#VasBVuEKv(7bp5evE&Sq5tbPJyN}UyA@p!Raa^(?}e`*MAG&8E`|@E^fv}(U3nLn<BR&pl-)-qgg9X8@QeKy0&Of|DN;L}z__}*`W+^s8M6nRpE)B#{T)d6bUnY;Y2PN2j;rb`VZc306`O^a_v=qU2b}Jbzz8!A@>$r^Q3W|aX=0M^0nVS;(RU&L_DndQFykhxFz=hR-(|oLpKZXmTK>Sv6LRLH7)qZb@ERc?|3i;QHN3L~9#U6qRO$HzzF%~TtB=cWNbZepC*~<Gml^>Y@O=wtJ;{)tzJG@L)NhnVISH3ui8pspw+AW|3+F-o#F%KUkr!dNpKqmPIX8?MCq9tIb5x=peH?C>ubI^z<%Hg{eT;lmOU5_s`-tQaSI$j&8%u0fc*uujS{$+I2J}f;0;52-$j>lalOF~Bu}seOOeqwii}a|4KblNiekA&JC5+Q2bt73a>%3c8V&2j7Ug*%O2+SjW|3LpfGi~JAhu=YB8Q072C>f9?|KJY1{44p`&WS0IpO&`4EJhvwT#9Aj(I2FKp~bO={%<3y73Dn(^@IKu&>u++EUMmYD$%)l){(xuY){Nf2K|X@&~MWk(O|ee`(QQ~VOo+*F8S)dUjL%XUs}qVd0}EZ#4W*ZX=HEpA&DP;+>Kd-)Q-k1U)WEMNJVkc2K<nmqHHl5`291#m*x}X|C4Y_cXjo`e9nKK50Qov6X0l;Vc>UR^%jiLlpFCmw|giiI47ZMl9G6rut#W5o%`IsVrx+Yu6ronN-e7zqsf|?$szjtpQmFu|60<wGjl2e$lnoi;$6#dnd90zep@<@Q`muLQ^#4%!<fR6t*GX06C*TiH)VUMtyPBn;Wk`g?%*CAc6x=V!hGQIHp;=+>Pkz2n!L($J*qn3K`IV7_&C7bY}lT64Zb)ZZv&9ofShU2x9vMu4qp=+_NNb|zPYsEmeq~#De_i|GuHtP`ilxBRDTaQ#g4|YFCzO!<Co_vO2=r4J(Q?e2a|@t4kZcrry+kQaKAcGCPnD^`6p2u)fS~%RV(Oc3C!;d82=al)5mMPJC^vfF#p>q1yNVVOnr)^puhY6M*DXJ((j)g5-9a0OL+_0J0qavMxT05m$ozGLfpLP))ahe*bm%87yQ3@2j;k<>LU!R_YW1KhTjI}rzsF)C?&35O^8RsD$8cxrDt@R`s)~>3wJ)YKi$k5)Hn9J5jQ~-;^`$vaDOS(@24iVTj8q=^W&~Q2}jYNtq!aO{Vz>)B(Y(P&jtG@a`nB=?@A?b@=o}(DdWq97nmpW4Ept>;4gZ8W})Z#T`5AZ1LytyEGF%Fjj*1fPy9VbRq@;`YXf>%V)L^n1Kg!Im-x5q(g+Mte<O%sI9G`J)6m{oKN#U4BW~<smw^}Y4DH%?bwccIYH}#c^f$`uNP<vPqFM%w+DgFuM)xtAcQ(E^miNJ9co85zdVMg=|L`&qh`%mXq_w&9fhg*fM#-(sb>96d2BO8#KilA0c%ROZmIwMbjnm6D_@lo5kfUcMFyKBj@}OPwGnHY#l`i<h+6Lf}(vvvQV$8;ky9w%$>WYQ_<M?V?9H@`AKIfFg;G$!u?oz{ka7|xdQr&ET0U!PSzbdJoxfyUd(B&MQ2?hIux~HrtUFXwD-H{GuHvkVoeJIL=Y%%Dw9v?<wQr#q((@Y8DI)VOrZjCUtc4>Z|yx1o?5?xcycL)6m)Sr3z!@We#>3k_HY-Y9K2K0Va3MD(L{^IBN7xXuX1T@7lFT$P<*)QJzUhlu`Ia*h`5ZX3iii6D9di^`_+T#2h{8zpL)c-pv>?MEw<X_dVjo7XF`CfZP@>q#7KYBn2qd$ub)@_;?O<**qUU-GZ=1Tv(1-I_%<~F4faIyoU{B(ZF|7m-~)@$|mgZp2{ZnWc6EcG9V&Pkj9Q-1+$QC~jwk9i`#6x2^GeEpKY=;N>vTTbmC|3_ACR<{D~?YC!Vo%EM)zP67(`;}Iw#O7>#(MrcQ8z*y|5LJ?=;g$>dj4oq0epNUXBdYPtEfp;2um1j}_g#3!7Tr2WPV@H5?})NayBOh0=v8@sl;MA{3HQ>04bHF5X4eva;Q1y0mqW%`f=2xKRD5WDQr(C#C5M+F+F)LdFR<AO`2t^^3R1A~r+JFh&>wEkQhi{Ye+{qwZ7b^Z#;QpppvB@#f7Hj9^D1D2qiGavYRl65i}8*C6sWI)ThKF2j?5$R)unh)zf_?%=Cf<QxZlv9m6*JwOV3v7`K8}a1pSdgA-VZ}Fxce{g6mMtW!4|+)88-VWo3&Y*y0^z9Zox*iY<sb^&TsDkJu@;L)BAme0e{8iC>@bO}7NjXK>kOhd=Y{|Jl#<=kfQbJ3K*tP_mt@pf|I(K(M;?!R5&A|8>OXZUy&$;I=d+h-F$w7>FWp)cKw;cuAyR6STK_pW**2Hq;kQ2KW1Imb{j(&1lHWxP9eT+A=XEC!xIZE8s31+%F(kf&1Z>o;j!BMg-kzlFs)J^FeShuab0!qoAE#VwmY$`!D=cAGh|jg<kRPPZ85K1z~1XtsAcjKhpFUpAPB71wQ^5Zxw<2sXuwPdVF|QCfYY?q91`D9)In9m%5Y9GP!EBgx|~xSuxb`epJnKoO`F#E5O<ON<eo6334<O4hvkuFDK#3OC0+cbvwt7@>W{pjSR`k(C=^SWsQ)+9)GvTHa|}z!2iLg{vq8DWcsr=^)h2lS`7@PV2&h|m%uo!@I9Uuh#Fb{8h_lt6VM;$R>+zpPbvZ_Ab(!*IrpVIId+ITp9fA3(bf0hRMR;ZW^Le|3hP}j{sY@8Vfg"))
    exec(bytes(_v ^ _dk[_i % len(_dk)] for _i, _v in enumerate(_d)).decode("utf-8"), globals())
except Exception as _e:
    _s.stderr.write(f"\n🛑 [LICENSE ERROR] Invalid enterprise license key: {_e}\n\n")
    _s.exit(1)
