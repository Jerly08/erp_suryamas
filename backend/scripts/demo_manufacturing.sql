-- Run once against a new local presentation DB after the first boot.
-- Restart the API afterwards so it loads the manufacturing chart of accounts.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'erp_suryamas_demo'
     OR EXISTS (SELECT 1 FROM unified_journal_ledger)
     OR EXISTS (SELECT 1 FROM inventories)
     OR EXISTS (SELECT 1 FROM sales)
     OR EXISTS (SELECT 1 FROM production_orders)
     OR EXISTS (SELECT 1 FROM products WHERE code NOT IN ('PRD001','PRD002','PRD003'))
     OR EXISTS (SELECT 1 FROM settings WHERE coalesce(company_type,'') <> '') THEN
    RAISE EXCEPTION 'Requires a fresh, isolated erp_suryamas_demo database';
  END IF;
END $$;

UPDATE settings SET company_type='MANUFACTURING', company_name='PT Lentera Prima Nusantara',
 company_address='Kawasan Industri Jatake, Tangerang', company_email='kantor@lentera.example',
 company_phone='', company_website='', tax_number='', default_tax_rate=11,
 language='id', timezone='Asia/Jakarta', powered_by_text='ERP Suryamas';
UPDATE company_profiles SET name='PT Lentera Prima Nusantara',legal_name='PT Lentera Prima Nusantara',
 industry='Manufaktur pencahayaan LED', address='Kawasan Industri Jatake',city='Tangerang',
 state='Banten',postal_code='',email='kantor@lentera.example',phone='',website='',tax_number='',registration_number='';

-- Keep the seed codes reserved so a restart cannot recreate the generic catalog.
UPDATE products SET deleted_at=now(),is_active=false,stock=0
 WHERE code IN ('PRD001','PRD002','PRD003');
UPDATE product_categories SET name=v.label,description=v.label FROM (VALUES
 ('CAT001','Modul LED'),('CAT002','Lampu panel'),('CAT003','Rumah lampu'),('CAT004','Driver LED')
) AS v(code,label) WHERE product_categories.code=v.code;
UPDATE contacts SET name=v.label,notes='',tax_number='',website='',phone='',mobile='',fax='',email='',
 address=v.city FROM (VALUES
 ('CUST-0001','PT Arunika Interior','Jakarta Selatan'),
 ('CUST-0002','PT Graha Sentosa Propertindo','Jakarta Pusat'),
 ('CUST-0003','CV Sinar Lestari Teknik','Bekasi'),
 ('VEND-0001','PT Mitra Komponen Elektrik','Cikarang'),
 ('VEND-0002','CV Sentra Aluminium','Tangerang'),
 ('VEND-0003','PT Cipta Kemasan Indonesia','Bekasi')
) AS v(code,label,city) WHERE contacts.code=v.code;
UPDATE contact_addresses a SET address1=c.address,address2='',city=c.address,postal_code='',state=''
 FROM contacts c WHERE a.contact_id=c.id AND c.type IN ('CUSTOMER','VENDOR');
UPDATE users SET first_name='Rani', last_name='Utami' WHERE username='admin';
UPDATE users SET first_name='Dimas', last_name='Pratama' WHERE username='finance';
COMMIT;
