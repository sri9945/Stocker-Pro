import type { SearchResultItem } from '../types/market';

export interface IndianStockDirectoryItem extends SearchResultItem {
  aliases?: string[];
}

/**
 * Curated 165+ major Indian NSE & BSE equities for 0ms instant search.
 * Remote Yahoo Finance search seamlessly merges underneath for all remaining 4,000+ NSE/BSE listings.
 */
export const INDIAN_STOCKS_DIRECTORY: IndianStockDirectoryItem[] = [
  // Nifty 50 Constituents
  { symbol: 'RELIANCE.NS', shortSymbol: 'RELIANCE', name: 'Reliance Industries Ltd', exchange: 'NSE', sector: 'Energy', aliases: ['RIL'] },
  { symbol: 'TCS.NS', shortSymbol: 'TCS', name: 'Tata Consultancy Services Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'HDFCBANK.NS', shortSymbol: 'HDFCBANK', name: 'HDFC Bank Ltd', exchange: 'NSE', sector: 'Banking', aliases: ['HDFC'] },
  { symbol: 'BHARTIARTL.NS', shortSymbol: 'BHARTIARTL', name: 'Bharti Airtel Ltd', exchange: 'NSE', sector: 'Telecom', aliases: ['AIRTEL'] },
  { symbol: 'ICICIBANK.NS', shortSymbol: 'ICICIBANK', name: 'ICICI Bank Ltd', exchange: 'NSE', sector: 'Banking', aliases: ['ICICI'] },
  { symbol: 'INFY.NS', shortSymbol: 'INFY', name: 'Infosys Ltd', exchange: 'NSE', sector: 'IT', aliases: ['INFOSYS'] },
  { symbol: 'SBIN.NS', shortSymbol: 'SBIN', name: 'State Bank of India', exchange: 'NSE', sector: 'Banking', aliases: ['SBI'] },
  { symbol: 'HINDUNILVR.NS', shortSymbol: 'HINDUNILVR', name: 'Hindustan Unilever Ltd', exchange: 'NSE', sector: 'FMCG', aliases: ['HUL'] },
  { symbol: 'ITC.NS', shortSymbol: 'ITC', name: 'ITC Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'LT.NS', shortSymbol: 'LT', name: 'Larsen & Toubro Ltd', exchange: 'NSE', sector: 'Infra', aliases: ['L&T', 'LARSEN'] },
  { symbol: 'BAJFINANCE.NS', shortSymbol: 'BAJFINANCE', name: 'Bajaj Finance Ltd', exchange: 'NSE', sector: 'NBFC' },
  { symbol: 'HCLTECH.NS', shortSymbol: 'HCLTECH', name: 'HCL Technologies Ltd', exchange: 'NSE', sector: 'IT', aliases: ['HCL'] },
  { symbol: 'SUNPHARMA.NS', shortSymbol: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries Ltd', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'MARUTI.NS', shortSymbol: 'MARUTI', name: 'Maruti Suzuki India Ltd', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'M&M.NS', shortSymbol: 'M&M', name: 'Mahindra & Mahindra Ltd', exchange: 'NSE', sector: 'Auto', aliases: ['MAHINDRA'] },
  { symbol: 'KOTAKBANK.NS', shortSymbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank Ltd', exchange: 'NSE', sector: 'Banking', aliases: ['KOTAK'] },
  { symbol: 'AXISBANK.NS', shortSymbol: 'AXISBANK', name: 'Axis Bank Ltd', exchange: 'NSE', sector: 'Banking', aliases: ['AXIS'] },
  { symbol: 'NTPC.NS', shortSymbol: 'NTPC', name: 'NTPC Ltd', exchange: 'NSE', sector: 'Power' },
  { symbol: 'ULTRACEMCO.NS', shortSymbol: 'ULTRACEMCO', name: 'UltraTech Cement Ltd', exchange: 'NSE', sector: 'Cement', aliases: ['ULTRATECH'] },
  { symbol: 'ONGC.NS', shortSymbol: 'ONGC', name: 'Oil & Natural Gas Corporation Ltd', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'TITAN.NS', shortSymbol: 'TITAN', name: 'Titan Company Ltd', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'ADANIPORTS.NS', shortSymbol: 'ADANIPORTS', name: 'Adani Ports & SEZ Ltd', exchange: 'NSE', sector: 'Infra' },
  { symbol: 'ADANIENT.NS', shortSymbol: 'ADANIENT', name: 'Adani Enterprises Ltd', exchange: 'NSE', sector: 'Conglomerate' },
  { symbol: 'BAJAJFINSV.NS', shortSymbol: 'BAJAJFINSV', name: 'Bajaj Finserv Ltd', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'POWERGRID.NS', shortSymbol: 'POWERGRID', name: 'Power Grid Corporation of India', exchange: 'NSE', sector: 'Power' },
  { symbol: 'WIPRO.NS', shortSymbol: 'WIPRO', name: 'Wipro Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'TATAMOTORS.NS', shortSymbol: 'TATAMOTORS', name: 'Tata Motors Ltd', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'TATASTEEL.NS', shortSymbol: 'TATASTEEL', name: 'Tata Steel Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'COALINDIA.NS', shortSymbol: 'COALINDIA', name: 'Coal India Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'ASIANPAINT.NS', shortSymbol: 'ASIANPAINT', name: 'Asian Paints Ltd', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'JSWSTEEL.NS', shortSymbol: 'JSWSTEEL', name: 'JSW Steel Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'BAJAJ-AUTO.NS', shortSymbol: 'BAJAJ-AUTO', name: 'Bajaj Auto Ltd', exchange: 'NSE', sector: 'Auto', aliases: ['BAJAJ AUTO'] },
  { symbol: 'TRENT.NS', shortSymbol: 'TRENT', name: 'Trent Ltd (Westside / Zudio)', exchange: 'NSE', sector: 'Retail', aliases: ['ZUDIO'] },
  { symbol: 'BEL.NS', shortSymbol: 'BEL', name: 'Bharat Electronics Ltd', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'NESTLEIND.NS', shortSymbol: 'NESTLEIND', name: 'Nestle India Ltd', exchange: 'NSE', sector: 'FMCG', aliases: ['NESTLE'] },
  { symbol: 'GRASIM.NS', shortSymbol: 'GRASIM', name: 'Grasim Industries Ltd', exchange: 'NSE', sector: 'Cement' },
  { symbol: 'SBILIFE.NS', shortSymbol: 'SBILIFE', name: 'SBI Life Insurance Company Ltd', exchange: 'NSE', sector: 'Insurance' },
  { symbol: 'HDFCLIFE.NS', shortSymbol: 'HDFCLIFE', name: 'HDFC Life Insurance Company Ltd', exchange: 'NSE', sector: 'Insurance' },
  { symbol: 'HINDALCO.NS', shortSymbol: 'HINDALCO', name: 'Hindalco Industries Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'TECHM.NS', shortSymbol: 'TECHM', name: 'Tech Mahindra Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'CIPLA.NS', shortSymbol: 'CIPLA', name: 'Cipla Ltd', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'DRREDDY.NS', shortSymbol: 'DRREDDY', name: "Dr. Reddy's Laboratories Ltd", exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'APOLLOHOSP.NS', shortSymbol: 'APOLLOHOSP', name: 'Apollo Hospitals Enterprise Ltd', exchange: 'NSE', sector: 'Healthcare', aliases: ['APOLLO'] },
  { symbol: 'EICHERMOT.NS', shortSymbol: 'EICHERMOT', name: 'Eicher Motors Ltd (Royal Enfield)', exchange: 'NSE', sector: 'Auto', aliases: ['ROYAL ENFIELD'] },
  { symbol: 'TATACONSUM.NS', shortSymbol: 'TATACONSUM', name: 'Tata Consumer Products Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'SHRIRAMFIN.NS', shortSymbol: 'SHRIRAMFIN', name: 'Shriram Finance Ltd', exchange: 'NSE', sector: 'NBFC' },
  { symbol: 'INDUSINDBK.NS', shortSymbol: 'INDUSINDBK', name: 'IndusInd Bank Ltd', exchange: 'NSE', sector: 'Banking', aliases: ['INDUSIND'] },
  { symbol: 'HEROMOTOCO.NS', shortSymbol: 'HEROMOTOCO', name: 'Hero MotoCorp Ltd', exchange: 'NSE', sector: 'Auto', aliases: ['HERO'] },
  { symbol: 'ETERNAL.NS', shortSymbol: 'ETERNAL', name: 'Eternal Ltd (Zomato / Blinkit)', exchange: 'NSE', sector: 'Consumer Tech', aliases: ['ZOMATO', 'BLINKIT'] },
  { symbol: 'JIOFIN.NS', shortSymbol: 'JIOFIN', name: 'Jio Financial Services Ltd', exchange: 'NSE', sector: 'Financials', aliases: ['JIO'] },

  // Defence, Railways, Power & PSU Favorites
  { symbol: 'HAL.NS', shortSymbol: 'HAL', name: 'Hindustan Aeronautics Ltd', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'MAZDOCK.NS', shortSymbol: 'MAZDOCK', name: 'Mazagon Dock Shipbuilders Ltd', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'COCHINSHIP.NS', shortSymbol: 'COCHINSHIP', name: 'Cochin Shipyard Ltd', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'BDL.NS', shortSymbol: 'BDL', name: 'Bharat Dynamics Ltd', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'GRSE.NS', shortSymbol: 'GRSE', name: 'Garden Reach Shipbuilders & Engineers', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'PARAS.NS', shortSymbol: 'PARAS', name: 'Paras Defence and Space Technologies', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'IRCTC.NS', shortSymbol: 'IRCTC', name: 'Indian Railway Catering & Tourism Corp', exchange: 'NSE', sector: 'Railways' },
  { symbol: 'RVNL.NS', shortSymbol: 'RVNL', name: 'Rail Vikas Nigam Ltd', exchange: 'NSE', sector: 'Railways' },
  { symbol: 'IRFC.NS', shortSymbol: 'IRFC', name: 'Indian Railway Finance Corporation', exchange: 'NSE', sector: 'Railways' },
  { symbol: 'IRCON.NS', shortSymbol: 'IRCON', name: 'Ircon International Ltd', exchange: 'NSE', sector: 'Railways' },
  { symbol: 'TITAGARH.NS', shortSymbol: 'TITAGARH', name: 'Titagarh Rail Systems Ltd', exchange: 'NSE', sector: 'Railways' },
  { symbol: 'BHEL.NS', shortSymbol: 'BHEL', name: 'Bharat Heavy Electricals Ltd', exchange: 'NSE', sector: 'Capital Goods' },
  { symbol: 'IREDA.NS', shortSymbol: 'IREDA', name: 'Indian Renewable Energy Dev Agency', exchange: 'NSE', sector: 'Power' },
  { symbol: 'PFC.NS', shortSymbol: 'PFC', name: 'Power Finance Corporation Ltd', exchange: 'NSE', sector: 'Power' },
  { symbol: 'RECLTD.NS', shortSymbol: 'RECLTD', name: 'REC Ltd', exchange: 'NSE', sector: 'Power', aliases: ['REC'] },
  { symbol: 'NHPC.NS', shortSymbol: 'NHPC', name: 'NHPC Ltd', exchange: 'NSE', sector: 'Power' },
  { symbol: 'SJVN.NS', shortSymbol: 'SJVN', name: 'SJVN Ltd', exchange: 'NSE', sector: 'Power' },
  { symbol: 'GAIL.NS', shortSymbol: 'GAIL', name: 'GAIL (India) Ltd', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'IOC.NS', shortSymbol: 'IOC', name: 'Indian Oil Corporation Ltd', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'BPCL.NS', shortSymbol: 'BPCL', name: 'Bharat Petroleum Corporation Ltd', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'HINDPETRO.NS', shortSymbol: 'HINDPETRO', name: 'Hindustan Petroleum Corporation Ltd', exchange: 'NSE', sector: 'Energy', aliases: ['HPCL'] },
  { symbol: 'SAIL.NS', shortSymbol: 'SAIL', name: 'Steel Authority of India Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'NMDC.NS', shortSymbol: 'NMDC', name: 'NMDC Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'NATIONALUM.NS', shortSymbol: 'NATIONALUM', name: 'National Aluminium Company Ltd', exchange: 'NSE', sector: 'Metals', aliases: ['NALCO'] },
  { symbol: 'NBCC.NS', shortSymbol: 'NBCC', name: 'NBCC (India) Ltd', exchange: 'NSE', sector: 'Infra' },
  { symbol: 'HUDCO.NS', shortSymbol: 'HUDCO', name: 'Housing & Urban Development Corp', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'LICI.NS', shortSymbol: 'LICI', name: 'Life Insurance Corporation of India', exchange: 'NSE', sector: 'Insurance', aliases: ['LIC'] },

  // High-Growth, Renewable, New-Age Tech & Retail Favorites
  { symbol: 'TATAPOWER.NS', shortSymbol: 'TATAPOWER', name: 'Tata Power Company Ltd', exchange: 'NSE', sector: 'Power' },
  { symbol: 'SUZLON.NS', shortSymbol: 'SUZLON', name: 'Suzlon Energy Ltd', exchange: 'NSE', sector: 'Renewable' },
  { symbol: 'ADANIGREEN.NS', shortSymbol: 'ADANIGREEN', name: 'Adani Green Energy Ltd', exchange: 'NSE', sector: 'Renewable' },
  { symbol: 'ADANIPOWER.NS', shortSymbol: 'ADANIPOWER', name: 'Adani Power Ltd', exchange: 'NSE', sector: 'Power' },
  { symbol: 'ATGL.NS', shortSymbol: 'ATGL', name: 'Adani Total Gas Ltd', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'ADANIENSOL.NS', shortSymbol: 'ADANIENSOL', name: 'Adani Energy Solutions Ltd', exchange: 'NSE', sector: 'Power' },
  { symbol: 'WAAREEENER.NS', shortSymbol: 'WAAREEENER', name: 'Waaree Energies Ltd', exchange: 'NSE', sector: 'Renewable', aliases: ['WAAREE'] },
  { symbol: 'PREMIERENE.NS', shortSymbol: 'PREMIERENE', name: 'Premier Energies Ltd', exchange: 'NSE', sector: 'Renewable' },
  { symbol: 'SWIGGY.NS', shortSymbol: 'SWIGGY', name: 'Swiggy Ltd', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'PAYTM.NS', shortSymbol: 'PAYTM', name: 'One 97 Communications Ltd (Paytm)', exchange: 'NSE', sector: 'Fintech' },
  { symbol: 'NYKAA.NS', shortSymbol: 'NYKAA', name: 'FSN E-Commerce Ventures Ltd (Nykaa)', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'POLICYBZR.NS', shortSymbol: 'POLICYBZR', name: 'PB Fintech Ltd (Policybazaar)', exchange: 'NSE', sector: 'Fintech', aliases: ['POLICYBAZAAR'] },
  { symbol: 'DELHIVERY.NS', shortSymbol: 'DELHIVERY', name: 'Delhivery Ltd', exchange: 'NSE', sector: 'Logistics' },
  { symbol: 'OLAELEC.NS', shortSymbol: 'OLAELEC', name: 'Ola Electric Mobility Ltd', exchange: 'NSE', sector: 'Auto', aliases: ['OLA'] },
  { symbol: 'IXIGO.NS', shortSymbol: 'IXIGO', name: 'Le Travenues Technology (ixigo)', exchange: 'NSE', sector: 'Consumer Tech' },
  { symbol: 'FIRSTCRY.NS', shortSymbol: 'FIRSTCRY', name: 'Brainbees Solutions Ltd (FirstCry)', exchange: 'NSE', sector: 'Retail' },
  { symbol: 'INDIGO.NS', shortSymbol: 'INDIGO', name: 'InterGlobe Aviation Ltd (IndiGo)', exchange: 'NSE', sector: 'Aviation' },

  // Banking, NBFC & Capital Markets
  { symbol: 'BANKBARODA.NS', shortSymbol: 'BANKBARODA', name: 'Bank of Baroda', exchange: 'NSE', sector: 'Banking', aliases: ['BOB'] },
  { symbol: 'PNB.NS', shortSymbol: 'PNB', name: 'Punjab National Bank', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'CANBK.NS', shortSymbol: 'CANBK', name: 'Canara Bank', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'UNIONBANK.NS', shortSymbol: 'UNIONBANK', name: 'Union Bank of India', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'IDFCFIRSTB.NS', shortSymbol: 'IDFCFIRSTB', name: 'IDFC First Bank Ltd', exchange: 'NSE', sector: 'Banking', aliases: ['IDFC'] },
  { symbol: 'FEDERALBNK.NS', shortSymbol: 'FEDERALBNK', name: 'Federal Bank Ltd', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'YESBANK.NS', shortSymbol: 'YESBANK', name: 'Yes Bank Ltd', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'AUBANK.NS', shortSymbol: 'AUBANK', name: 'AU Small Finance Bank Ltd', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'BANDHANBNK.NS', shortSymbol: 'BANDHANBNK', name: 'Bandhan Bank Ltd', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'RBLBANK.NS', shortSymbol: 'RBLBANK', name: 'RBL Bank Ltd', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'BSE.NS', shortSymbol: 'BSE', name: 'BSE Ltd', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'CDSL.NS', shortSymbol: 'CDSL', name: 'Central Depository Services (India)', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'MCX.NS', shortSymbol: 'MCX', name: 'Multi Commodity Exchange of India', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'ANGELONE.NS', shortSymbol: 'ANGELONE', name: 'Angel One Ltd', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'CAMS.NS', shortSymbol: 'CAMS', name: 'Computer Age Management Services', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'KFINTECH.NS', shortSymbol: 'KFINTECH', name: 'KFin Technologies Ltd', exchange: 'NSE', sector: 'Capital Markets' },
  { symbol: 'HDFCAMC.NS', shortSymbol: 'HDFCAMC', name: 'HDFC Asset Management Company', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'CHOLAFIN.NS', shortSymbol: 'CHOLAFIN', name: 'Cholamandalam Investment & Finance', exchange: 'NSE', sector: 'NBFC' },
  { symbol: 'MUTHOOTFIN.NS', shortSymbol: 'MUTHOOTFIN', name: 'Muthoot Finance Ltd', exchange: 'NSE', sector: 'NBFC' },
  { symbol: 'BAJAJHFL.NS', shortSymbol: 'BAJAJHFL', name: 'Bajaj Housing Finance Ltd', exchange: 'NSE', sector: 'NBFC' },
  { symbol: 'SBICARD.NS', shortSymbol: 'SBICARD', name: 'SBI Cards and Payment Services', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'ICICIGI.NS', shortSymbol: 'ICICIGI', name: 'ICICI Lombard General Insurance', exchange: 'NSE', sector: 'Insurance' },
  { symbol: 'ICICIPRULI.NS', shortSymbol: 'ICICIPRULI', name: 'ICICI Prudential Life Insurance', exchange: 'NSE', sector: 'Insurance' },

  // IT, Electronics, Telecom & Tata Group
  { symbol: 'LTIM.NS', shortSymbol: 'LTIM', name: 'LTIMindtree Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'PERSISTENT.NS', shortSymbol: 'PERSISTENT', name: 'Persistent Systems Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'COFORGE.NS', shortSymbol: 'COFORGE', name: 'Coforge Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'MPHASIS.NS', shortSymbol: 'MPHASIS', name: 'Mphasis Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'KPITTECH.NS', shortSymbol: 'KPITTECH', name: 'KPIT Technologies Ltd', exchange: 'NSE', sector: 'IT', aliases: ['KPIT'] },
  { symbol: 'TATAELXSI.NS', shortSymbol: 'TATAELXSI', name: 'Tata Elxsi Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'TATATECH.NS', shortSymbol: 'TATATECH', name: 'Tata Technologies Ltd', exchange: 'NSE', sector: 'IT' },
  { symbol: 'TATACOMM.NS', shortSymbol: 'TATACOMM', name: 'Tata Communications Ltd', exchange: 'NSE', sector: 'Telecom' },
  { symbol: 'TATACHEM.NS', shortSymbol: 'TATACHEM', name: 'Tata Chemicals Ltd', exchange: 'NSE', sector: 'Chemicals' },
  { symbol: 'INDHOTEL.NS', shortSymbol: 'INDHOTEL', name: 'Indian Hotels Company Ltd (Taj)', exchange: 'NSE', sector: 'Hospitality', aliases: ['TAJ'] },
  { symbol: 'VOLTAS.NS', shortSymbol: 'VOLTAS', name: 'Voltas Ltd', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'DIXON.NS', shortSymbol: 'DIXON', name: 'Dixon Technologies (India) Ltd', exchange: 'NSE', sector: 'Electronics' },
  { symbol: 'KAYNES.NS', shortSymbol: 'KAYNES', name: 'Kaynes Technology India Ltd', exchange: 'NSE', sector: 'Electronics' },
  { symbol: 'IDEA.NS', shortSymbol: 'IDEA', name: 'Vodafone Idea Ltd', exchange: 'NSE', sector: 'Telecom', aliases: ['VODAFONE', 'VI'] },
  { symbol: 'INDUSTOWER.NS', shortSymbol: 'INDUSTOWER', name: 'Indus Towers Ltd', exchange: 'NSE', sector: 'Telecom' },
  { symbol: 'NAUKRI.NS', shortSymbol: 'NAUKRI', name: 'Info Edge (India) Ltd (Naukri)', exchange: 'NSE', sector: 'Consumer Tech' },

  // Auto, Capital Goods, Infra, Metals, Pharma, Consumer & Real Estate
  { symbol: 'TVSMOTOR.NS', shortSymbol: 'TVSMOTOR', name: 'TVS Motor Company Ltd', exchange: 'NSE', sector: 'Auto', aliases: ['TVS'] },
  { symbol: 'ASHOKLEY.NS', shortSymbol: 'ASHOKLEY', name: 'Ashok Leyland Ltd', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'MOTHERSON.NS', shortSymbol: 'MOTHERSON', name: 'Samvardhana Motherson Intl Ltd', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'BHARATFORG.NS', shortSymbol: 'BHARATFORG', name: 'Bharat Forge Ltd', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'MRF.NS', shortSymbol: 'MRF', name: 'MRF Ltd', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'SIEMENS.NS', shortSymbol: 'SIEMENS', name: 'Siemens Ltd', exchange: 'NSE', sector: 'Capital Goods' },
  { symbol: 'ABB.NS', shortSymbol: 'ABB', name: 'ABB India Ltd', exchange: 'NSE', sector: 'Capital Goods' },
  { symbol: 'CGPOWER.NS', shortSymbol: 'CGPOWER', name: 'CG Power and Industrial Solutions', exchange: 'NSE', sector: 'Capital Goods' },
  { symbol: 'CUMMINSIND.NS', shortSymbol: 'CUMMINSIND', name: 'Cummins India Ltd', exchange: 'NSE', sector: 'Capital Goods' },
  { symbol: 'POLYCAB.NS', shortSymbol: 'POLYCAB', name: 'Polycab India Ltd', exchange: 'NSE', sector: 'Capital Goods' },
  { symbol: 'HAVELLS.NS', shortSymbol: 'HAVELLS', name: 'Havells India Ltd', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'VEDL.NS', shortSymbol: 'VEDL', name: 'Vedanta Ltd', exchange: 'NSE', sector: 'Metals', aliases: ['VEDANTA'] },
  { symbol: 'HINDZINC.NS', shortSymbol: 'HINDZINC', name: 'Hindustan Zinc Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'JINDALSTEL.NS', shortSymbol: 'JINDALSTEL', name: 'Jindal Steel & Power Ltd', exchange: 'NSE', sector: 'Metals' },
  { symbol: 'AMBUJACEM.NS', shortSymbol: 'AMBUJACEM', name: 'Ambuja Cements Ltd', exchange: 'NSE', sector: 'Cement' },
  { symbol: 'SHREECEM.NS', shortSymbol: 'SHREECEM', name: 'Shree Cement Ltd', exchange: 'NSE', sector: 'Cement' },
  { symbol: 'ACC.NS', shortSymbol: 'ACC', name: 'ACC Ltd', exchange: 'NSE', sector: 'Cement' },
  { symbol: 'DLF.NS', shortSymbol: 'DLF', name: 'DLF Ltd', exchange: 'NSE', sector: 'Real Estate' },
  { symbol: 'GODREJPROP.NS', shortSymbol: 'GODREJPROP', name: 'Godrej Properties Ltd', exchange: 'NSE', sector: 'Real Estate' },
  { symbol: 'OBEROIRLTY.NS', shortSymbol: 'OBEROIRLTY', name: 'Oberoi Realty Ltd', exchange: 'NSE', sector: 'Real Estate' },
  { symbol: 'LODHA.NS', shortSymbol: 'LODHA', name: 'Macrotech Developers Ltd (Lodha)', exchange: 'NSE', sector: 'Real Estate' },
  { symbol: 'PRESTIGE.NS', shortSymbol: 'PRESTIGE', name: 'Prestige Estates Projects Ltd', exchange: 'NSE', sector: 'Real Estate' },
  { symbol: 'DIVISLAB.NS', shortSymbol: 'DIVISLAB', name: "Divi's Laboratories Ltd", exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'LUPIN.NS', shortSymbol: 'LUPIN', name: 'Lupin Ltd', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'AUROPHARMA.NS', shortSymbol: 'AUROPHARMA', name: 'Aurobindo Pharma Ltd', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'TORNTPHARM.NS', shortSymbol: 'TORNTPHARM', name: 'Torrent Pharmaceuticals Ltd', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'ZYDUSLIFE.NS', shortSymbol: 'ZYDUSLIFE', name: 'Zydus Lifesciences Ltd', exchange: 'NSE', sector: 'Pharma' },
  { symbol: 'MAXHEALTH.NS', shortSymbol: 'MAXHEALTH', name: 'Max Healthcare Institute Ltd', exchange: 'NSE', sector: 'Healthcare' },
  { symbol: 'DMART.NS', shortSymbol: 'DMART', name: 'Avenue Supermarts Ltd (DMart)', exchange: 'NSE', sector: 'Retail' },
  { symbol: 'VBL.NS', shortSymbol: 'VBL', name: 'Varun Beverages Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'BRITANNIA.NS', shortSymbol: 'BRITANNIA', name: 'Britannia Industries Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'GODREJCP.NS', shortSymbol: 'GODREJCP', name: 'Godrej Consumer Products Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'DABUR.NS', shortSymbol: 'DABUR', name: 'Dabur India Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'MARICO.NS', shortSymbol: 'MARICO', name: 'Marico Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'COLPAL.NS', shortSymbol: 'COLPAL', name: 'Colgate-Palmolive (India) Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'PIDILITIND.NS', shortSymbol: 'PIDILITIND', name: 'Pidilite Industries Ltd (Fevicol)', exchange: 'NSE', sector: 'Chemicals', aliases: ['PIDILITE'] },
  { symbol: 'SRF.NS', shortSymbol: 'SRF', name: 'SRF Ltd', exchange: 'NSE', sector: 'Chemicals' },
  { symbol: 'KALYANKJIL.NS', shortSymbol: 'KALYANKJIL', name: 'Kalyan Jewellers India Ltd', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'UNITDSPR.NS', shortSymbol: 'UNITDSPR', name: 'United Spirits Ltd', exchange: 'NSE', sector: 'FMCG' },
  { symbol: 'JUBLFOOD.NS', shortSymbol: 'JUBLFOOD', name: "Jubilant FoodWorks Ltd (Domino's)", exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'RELIANCE.BO', shortSymbol: 'RELIANCE', name: 'Reliance Industries Ltd (BSE)', exchange: 'BSE', sector: 'Energy' },
  { symbol: 'TCS.BO', shortSymbol: 'TCS', name: 'Tata Consultancy Services (BSE)', exchange: 'BSE', sector: 'IT' },
  { symbol: 'HDFCBANK.BO', shortSymbol: 'HDFCBANK', name: 'HDFC Bank Ltd (BSE)', exchange: 'BSE', sector: 'Banking' },
];

/**
 * 0ms ranked local search across 165+ Indian equities (exact symbol > prefix > alias > name > sector).
 */
export function searchLocalIndianStocks(query: string, limit = 12): SearchResultItem[] {
  const q = query.trim().toUpperCase();
  if (!q) return [];

  const scored: Array<{ item: IndianStockDirectoryItem; score: number }> = [];
  for (const item of INDIAN_STOCKS_DIRECTORY) {
    const shortU = item.shortSymbol.toUpperCase();
    const symU = item.symbol.toUpperCase();
    const nameU = item.name.toUpperCase();
    const sectorU = item.sector.toUpperCase();
    const aliases = item.aliases ?? [];

    let score = 0;
    if (shortU === q || symU === q) score = 100;
    else if (aliases.some((a) => a === q)) score = 95;
    else if (shortU.startsWith(q)) score = 85;
    else if (aliases.some((a) => a.startsWith(q))) score = 78;
    else if (nameU.startsWith(q)) score = 70;
    else if (shortU.includes(q)) score = 60;
    else if (nameU.includes(q)) score = 45;
    else if (aliases.some((a) => a.includes(q))) score = 40;
    else if (sectorU.includes(q)) score = 25;

    if (score > 0) {
      // Slightly prefer NSE over duplicate BSE entries when scores tie
      if (item.exchange === 'NSE') score += 1;
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.item.shortSymbol.localeCompare(b.item.shortSymbol));
  return scored.slice(0, limit).map(({ item }) => ({
    symbol: item.symbol,
    shortSymbol: item.shortSymbol,
    name: item.name,
    exchange: item.exchange,
    sector: item.sector,
  }));
}
